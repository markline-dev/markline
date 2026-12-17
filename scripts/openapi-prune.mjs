/**
 * Removes everything `api.hideExtensions` hides from a raw spec, so the rest of
 * the pipeline (tables, samples, Try it, events) can't publish it by accident.
 * Pure: returns a pruned copy and leaves the input alone. Plain JS so the build
 * script applies the same hiding as the pages; its types are openapi-prune.d.mts.
 *
 * It walks the document by position, so a tag, status code or schema that
 * happens to be called `default` or `example` is just a name. A flagged
 * component is deleted, along with whatever can't exist without it.
 *
 * What's left of a hidden shape: an operation whose whole request schema is
 * hidden has no body, and a response keeps its status and description without
 * one. A query or header parameter with a hidden schema goes. A hidden path
 * parameter (flagged itself, beside its `$ref`, by the `$ref`'s target or by its
 * schema) can't go,
 * because the URL needs it: it's kept as its name only, still required, with no
 * description, schema or example (hiddenPathParams() says which, for the build
 * to print). A parameter component that only such uses named goes, so the root
 * keeps nothing of it either. Object examples lose the
 * declared hidden keys. Undeclared keys, examples written as strings and
 * `x-codeSamples` aren't rewritten.
 *
 * A `$ref` can point anywhere, not just at a component. What's inside something
 * flagged is hidden with it. Otherwise the target is moved: its visible part is
 * kept under MOVED and the `$ref` points there. Left in place, it might be where
 * nothing is pruned (`$defs`, `#/x-shared/…`), or a list's hidden entries going
 * would leave `…/parameters/1` pointing at another parameter.
 */
import { escapeKey, findRef } from "./openapi-ref.mjs";

const METHODS = ["get", "post", "put", "patch", "delete", "options", "head"];
const COMPONENT_SECTIONS = ["schemas", "responses", "parameters", "requestBodies", "headers", "callbacks", "pathItems"];
/** Schema keywords holding one schema, or a list of them. */
const SUBSCHEMA_KEYS = ["not", "contains", "if", "then", "else", "propertyNames"];
/** Keys whose value maps names to things, so a flag's name in it is only a name. */
const MAP_KEYS = new Set([...COMPONENT_SECTIONS, "components", "paths", "webhooks", "x-webhooks", "x-events", "properties", "patternProperties", "$defs", "definitions", "content", "examples"]);
/** Where the pruned root keeps the targets of `$ref`s to anything but a component. */
const MOVED = "x-markline-refs";
const STRUCTURAL_KEYS = ["type", "$ref", "properties", "items", "allOf", "anyOf", "oneOf", "enum", "const", "additionalProperties", "format"];

const isNode = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const hasProps = (s) => isNode(s.properties) && Object.keys(s.properties).length > 0;

const isNull = (s) =>
  isNode(s) && (s.type === "null" || s.const === null || (Array.isArray(s.type) && s.type.length === 1 && s.type[0] === "null"));

/** What makes two parameters the same one: name and `in`. Header names ignore case. */
function parameterKey(p) {
  if (!isNode(p) || typeof p.name !== "string") return undefined;
  return `${p.in} ${p.in === "header" ? p.name.toLowerCase() : p.name}`;
}

/**
 * An operation's parameters: the path item's, each replaced in its place by the
 * operation's own of the same name and `in`, then the rest of the operation's.
 * `resolve` follows a `$ref`; the entries themselves come back as written.
 */
export function mergeParameters(shared, own, resolve) {
  const key = (p) => parameterKey(resolve(p));
  const mine = Array.isArray(own) ? own : [];
  const used = new Set();
  const out = (Array.isArray(shared) ? shared : []).flatMap((p) => {
    const k = key(p);
    const over = k === undefined ? [] : mine.filter((o) => key(o) === k);
    if (!over.length) return [p];
    if (used.has(k)) return [];
    used.add(k);
    return over;
  });
  return [...out, ...mine.filter((o) => !used.has(key(o)))];
}

/** One way to write where a node is, from the keys leading to it. */
const refId = (keys) => `#/${keys.map(escapeKey).join("/")}`;
const componentId = (section, name) => refId(["components", section, name]);

/** Whether these keys lead to a component, which document() prunes where it is. */
const isComponent = (keys) => keys.length === 3 && keys[0] === "components" && COMPONENT_SECTIONS.includes(keys[1]);

class Pruner {
  /** Deleted components, as refId() writes them. */
  gone = new Set();
  /** What a hidden path parameter was cut away from (pathStub), and the chain behind it, as refId() writes them. */
  stubbed = new Set();
  /** The targets to keep under MOVED: refId(), their key there, → the node and how to prune it. The pages prune the document and its root apart, so the keys mustn't depend on order. */
  moved = new Map();
  /** Schemas schemaGone() is following a `$ref` into, so a cycle ends. */
  following = new Set();
  root;
  exts;

  constructor(root, exts) {
    this.root = root;
    this.exts = exts;
    const components = isNode(root.components) ? root.components : {};
    for (const section of COMPONENT_SECTIONS) {
      for (const [name, item] of Object.entries(isNode(components[section]) ? components[section] : {})) {
        if (!this.refGone(item)) continue;
        // A path parameter can't go, as the URL needs it: it's cut to its name (pathStub).
        if (section === "parameters" && item.in === "path") continue;
        this.gone.add(componentId(section, name));
      }
    }
    // A schema can be left with nothing but deleted ones, which can do the same
    // to another, so this repeats until nothing changes.
    const schemas = isNode(components.schemas) ? components.schemas : {};
    for (let changed = true; changed;) {
      changed = false;
      for (const [name, schema] of Object.entries(schemas)) {
        const ref = componentId("schemas", name);
        if (this.gone.has(ref) || !this.schemaGone(schema)) continue;
        this.gone.add(ref);
        changed = true;
      }
    }
  }

  ownFlag(node) {
    return isNode(node) && this.exts.some((e) => !!node[e]);
  }

  /** The node a `$ref` points at, through chains; undefined when it's a cycle or missing. */
  resolve(node, seen = new Set()) {
    if (!isNode(node) || typeof node.$ref !== "string") return node;
    if (seen.has(node.$ref)) return undefined;
    seen.add(node.$ref);
    return this.resolve(findRef(this.root, node.$ref)?.node, seen);
  }

  /** Flagged, or a reference (through chains) to something deleted or flagged, or inside it. */
  refGone(node, seen = new Set()) {
    if (!isNode(node)) return false;
    if (this.ownFlag(node)) return true;
    if (typeof node.$ref !== "string" || seen.has(node.$ref)) return false;
    seen.add(node.$ref);
    const found = findRef(this.root, node.$ref);
    if (!found) return false;
    return this.gone.has(refId(found.keys)) || this.insideHidden(found.keys) || this.refGone(found.node, seen);
  }

  /** Whether the node at `keys` is inside something deleted or flagged. */
  insideHidden(keys) {
    if (keys.length > 3 && this.gone.has(refId(keys.slice(0, 3)))) return true;
    let node = this.root;
    let map = false;
    for (const key of keys.slice(0, -1)) {
      node = node[key];
      map = !map && MAP_KEYS.has(key);
      if (!map && this.ownFlag(node)) return true;
    }
    return false;
  }

  /** How `gone` and `stubbed` write what a `$ref` points at, as one node can be written several ways. */
  idOf(ref) {
    const found = findRef(this.root, ref);
    return found ? refId(found.keys) : ref;
  }

  /** A node whose `$ref` points at anything but a component, pointing at its moved target instead (see MOVED). Any other as it is. */
  move(node, prune) {
    const found = isNode(node) && typeof node.$ref === "string" ? findRef(this.root, node.$ref) : undefined;
    if (!found || isComponent(found.keys)) return node;
    const id = refId(found.keys);
    if (!this.moved.has(id)) this.moved.set(id, { node: found.node, prune });
    return { ...node, $ref: refId([MOVED, id]) };
  }

  /** Whether nothing visible would be left of this schema. Follows a `$ref` to a component only through `gone`. */
  schemaGone(s) {
    if (!isNode(s)) return false;
    if (this.refGone(s)) return true;
    if (typeof s.$ref === "string") {
      const found = findRef(this.root, s.$ref);
      if (found && !isComponent(found.keys) && !this.following.has(found.node)) {
        this.following.add(found.node);
        const gone = this.schemaGone(found.node);
        this.following.delete(found.node);
        if (gone) return true;
      }
    }
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (types.includes("array") && this.schemaGone(s.items)) return true;
    for (const key of ["anyOf", "oneOf"]) {
      const real = Array.isArray(s[key]) ? s[key].filter((m) => !isNull(m)) : [];
      if (real.length && real.every((m) => this.schemaGone(m))) return true;
    }
    if (hasProps(s)) return false;
    // `allOf: [Hidden, { nullable: true, description }]`: only the parts with a shape count.
    const parts = Array.isArray(s.allOf) ? s.allOf.filter((p) => isNode(p) && STRUCTURAL_KEYS.some((k) => k in p)) : [];
    if (parts.length && parts.every((p) => this.schemaGone(p))) return true;
    return !parts.length && isNode(s.additionalProperties) && this.schemaGone(s.additionalProperties);
  }

  /** Remove hidden keys from an example, by the original schema. Non-objects pass through. */
  cleanExample(value, schema, depth = 0) {
    const s = this.resolve(schema);
    if (!isNode(s) || depth > 32) return value;
    if (Array.isArray(value)) return value.map((v) => this.cleanExample(v, s.items, depth + 1));
    if (!isNode(value)) return value;
    let out = { ...value };
    for (const key of ["allOf", "anyOf", "oneOf"]) {
      for (const m of Array.isArray(s[key]) ? s[key] : []) {
        if (this.schemaGone(m)) {
          const props = this.resolve(m)?.properties;
          for (const name of Object.keys(isNode(props) ? props : {})) delete out[name];
        } else {
          out = this.cleanExample(out, m, depth + 1);
        }
      }
    }
    const props = isNode(s.properties) ? s.properties : {};
    for (const [k, v] of Object.entries(out)) {
      const declared = Object.prototype.hasOwnProperty.call(props, k);
      const sub = declared ? props[k] : s.additionalProperties;
      if (!isNode(sub)) continue;
      if (this.schemaGone(sub)) delete out[k];
      else out[k] = this.cleanExample(v, sub, depth + 1);
    }
    return out;
  }

  /** The visible part of a schema that isn't itself gone. */
  schema(s) {
    if (!isNode(s)) return s;
    const out = { ...this.move(s, (x) => this.schema(x)) };
    if (isNode(s.properties)) {
      const props = {};
      const dropped = new Set();
      for (const [name, sub] of Object.entries(s.properties)) {
        if (this.schemaGone(sub)) dropped.add(name);
        else props[name] = this.schema(sub);
      }
      out.properties = props;
      if (dropped.size && Array.isArray(s.required)) out.required = s.required.filter((r) => !dropped.has(r));
    }
    for (const key of ["patternProperties", "$defs", "definitions"]) {
      if (!isNode(s[key])) continue;
      out[key] = Object.fromEntries(
        Object.entries(s[key]).filter(([, v]) => !this.schemaGone(v)).map(([k, v]) => [k, this.schema(v)]),
      );
    }
    if ("items" in s) {
      if (this.schemaGone(s.items)) delete out.items;
      else out.items = this.schema(s.items);
    }
    if (isNode(s.additionalProperties)) {
      if (this.schemaGone(s.additionalProperties)) delete out.additionalProperties;
      else out.additionalProperties = this.schema(s.additionalProperties);
    }
    for (const key of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
      if (!Array.isArray(s[key])) continue;
      out[key] = s[key].filter((m) => !this.schemaGone(m)).map((m) => this.schema(m));
      if (key === "allOf" && !out[key].length) delete out[key];
    }
    for (const key of SUBSCHEMA_KEYS) if (isNode(s[key])) out[key] = this.schema(s[key]);
    if (isNode(s.discriminator?.mapping)) {
      out.discriminator = {
        ...s.discriminator,
        mapping: Object.fromEntries(Object.entries(s.discriminator.mapping).filter(([, ref]) => !this.gone.has(this.idOf(String(ref))))),
      };
    }
    if ("example" in s) out.example = this.cleanExample(s.example, s);
    if (Array.isArray(s.examples)) out.examples = s.examples.map((e) => this.cleanExample(e, s));
    if ("default" in s) out.default = this.cleanExample(s.default, s);
    return out;
  }

  /** A `content` map, without media types whose whole schema is hidden. */
  content(content) {
    if (!isNode(content)) return undefined;
    const out = {};
    for (const [type, media] of Object.entries(content)) {
      if (!isNode(media)) {
        out[type] = media;
        continue;
      }
      if (this.schemaGone(media.schema)) continue;
      const m = { ...media };
      if ("schema" in media) m.schema = this.schema(media.schema);
      if ("example" in media) m.example = this.cleanExample(media.example, media.schema);
      if (isNode(media.examples)) {
        m.examples = Object.fromEntries(
          Object.entries(media.examples).map(([name, ex]) => [
            name,
            isNode(ex) && "value" in ex ? { ...ex, value: this.cleanExample(ex.value, media.schema) } : ex,
          ]),
        );
      }
      if (isNode(media.encoding)) {
        const props = this.resolve(media.schema)?.properties;
        m.encoding = Object.fromEntries(
          Object.entries(media.encoding).filter(([field]) => !(isNode(props) && this.schemaGone(props[field]))),
        );
      }
      out[type] = m;
    }
    return out;
  }

  body(given) {
    const item = this.move(given, (x) => this.body(x));
    if (!isNode(item) || !("content" in item)) return item;
    return { ...item, content: this.content(item.content) };
  }

  response(item) {
    if (!isNode(item)) return item;
    const out = { ...this.move(item, (x) => this.response(x)) };
    if ("content" in item) out.content = this.content(item.content);
    if (isNode(item.headers)) {
      out.headers = Object.fromEntries(
        Object.entries(item.headers)
          .filter(([, h]) => !this.refGone(h) && !this.schemaGone(this.resolve(h)?.schema))
          .map(([name, h]) => [name, this.parameter(h)]),
      );
    }
    return out;
  }

  parameter(p) {
    if (!isNode(p)) return p;
    if (typeof p.$ref === "string") return this.move(p, (x) => this.parameter(x));
    const out = { ...p };
    if (this.schemaGone(p.schema)) delete out.schema;
    else if ("schema" in p) out.schema = this.schema(p.schema);
    if ("example" in p) out.example = this.cleanExample(p.example, p.schema);
    if ("content" in p) out.content = this.content(p.content);
    return out;
  }

  /** A parameter that hideExtensions hides: flagged itself (beside a `$ref` too), by its `$ref`'s target, or by its schema. */
  paramHidden(p) {
    return this.refGone(p) || this.schemaGone(this.resolve(p)?.schema);
  }

  /** A hidden path parameter as what's left of it: its name, required. Undefined for any other parameter. */
  pathStub(p) {
    const target = this.resolve(p);
    if (target?.in !== "path" || typeof target.name !== "string" || !this.paramHidden(p)) return undefined;
    // The stub replaces the `$ref`; a component only stubbed uses pointed at goes (document()).
    for (let n = p, seen = 0; isNode(n) && typeof n.$ref === "string" && seen < 32; seen++) {
      this.stubbed.add(this.idOf(n.$ref));
      n = findRef(this.root, n.$ref)?.node;
    }
    return { name: target.name, in: "path", required: true };
  }

  parameters(list) {
    if (!Array.isArray(list)) return list;
    return list
      .filter((p) => this.resolve(p)?.in === "path" || !this.paramHidden(p))
      .map((p) => this.pathStub(p) ?? this.parameter(p));
  }

  /** `x-events` as a `name → definition` map; a list of bare names has nothing to clean. */
  events(events) {
    if (!isNode(events)) return events;
    return Object.fromEntries(
      Object.entries(events)
        .filter(([, e]) => !this.ownFlag(e))
        .map(([name, e]) => {
          if (!isNode(e)) return [name, e];
          const out = { ...e };
          for (const key of ["payload", "schema"]) {
            if (!(key in e)) continue;
            if (this.schemaGone(e[key])) delete out[key];
            else out[key] = this.schema(e[key]);
          }
          if ("requestBody" in e) out.requestBody = this.body(e.requestBody);
          return [name, out];
        }),
    );
  }

  operation(op) {
    if (!isNode(op)) return op;
    const out = { ...this.move(op, (x) => this.operation(x)) };
    if ("parameters" in op) out.parameters = this.parameters(op.parameters);
    if (isNode(op.requestBody)) {
      const body = this.body(op.requestBody);
      // Every media type hidden means there's no body left to document.
      if (isNode(body.content) && !Object.keys(body.content).length) delete out.requestBody;
      else out.requestBody = body;
    }
    if (isNode(op.responses)) {
      out.responses = Object.fromEntries(Object.entries(op.responses).map(([status, r]) => [status, this.response(r)]));
    }
    if (isNode(op.callbacks)) {
      // A callback flagged itself (or by its $ref's target) goes, as a flagged path
      // item does; one left with no path items would still list as an event.
      out.callbacks = Object.fromEntries(
        Object.entries(op.callbacks)
          .filter(([, cb]) => {
            if (this.refGone(cb)) return false;
            // A $ref to a callback component whose path items are all hidden is as empty.
            const target = typeof cb?.$ref === "string" ? this.resolve(cb) : undefined;
            return !isNode(target) || Object.keys(this.pathItems(target)).length > 0;
          })
          .map(([name, cb]) => [name, isNode(cb) && typeof cb.$ref !== "string" ? this.pathItems(cb) : this.move(cb, (x) => this.pathItems(x))])
          .filter(([, cb]) => !isNode(cb) || Object.keys(cb).length > 0),
      );
    }
    if ("x-events" in op) out["x-events"] = this.events(op["x-events"]);
    return out;
  }

  /**
   * Whether an operation hides a parameter its path item declares too. Dropping
   * only the operation's would bring the path item's back.
   */
  hidesShared(item) {
    const resolve = (p) => this.resolve(p);
    const shared = new Set((Array.isArray(item.parameters) ? item.parameters : []).map((p) => parameterKey(resolve(p))).filter(Boolean));
    return shared.size > 0 && METHODS.some((m) =>
      Array.isArray(item[m]?.parameters) &&
      item[m].parameters.some((p) => shared.has(parameterKey(resolve(p))) && this.paramHidden(p)),
    );
  }

  /** A `paths`-shaped map, without hidden path items and the operations in them. */
  pathItems(items) {
    const out = {};
    for (const [key, given] of Object.entries(isNode(items) ? items : {})) {
      if (this.refGone(given)) continue;
      if (!isNode(given)) {
        out[key] = given;
        continue;
      }
      let item = this.move(given, (x) => this.pathItems({ x }).x);
      if (this.hidesShared(given)) {
        // Each operation gets its own full list, so a hidden one goes from that operation only.
        const { parameters: shared, ...rest } = given;
        // A hidden one that every operation declares again is in none of those lists:
        // note it here, so its component still goes from the root.
        for (const p of shared) this.pathStub(p);
        item = rest;
        for (const m of METHODS) {
          if (isNode(given[m])) item[m] = { ...given[m], parameters: mergeParameters(shared, given[m].parameters, (p) => this.resolve(p)) };
        }
      }
      const kept = { ...item };
      for (const m of METHODS) {
        if (!isNode(item[m])) continue;
        if (this.ownFlag(item[m])) delete kept[m];
        else kept[m] = this.operation(item[m]);
      }
      // A webhook or callback whose every operation was hidden goes with them.
      if (METHODS.some((m) => isNode(item[m])) && !METHODS.some((m) => isNode(kept[m]))) continue;
      if ("parameters" in item) kept.parameters = this.parameters(item.parameters);
      out[key] = kept;
    }
    return out;
  }

  section(items, section, each) {
    return Object.fromEntries(
      Object.entries(isNode(items) ? items : {})
        .filter(([name]) => !this.gone.has(componentId(section, name)))
        .map(([name, item]) => [name, each(item)]),
    );
  }

  document() {
    const raw = this.root;
    const out = { ...raw };
    for (const key of ["paths", "webhooks", "x-webhooks"]) if (isNode(raw[key])) out[key] = this.pathItems(raw[key]);
    if (Array.isArray(raw.tags)) {
      out.tags = raw.tags.map((t) => (isNode(t) && "x-events" in t ? { ...t, "x-events": this.events(t["x-events"]) } : t));
    }
    if (isNode(raw.components)) {
      const c = { ...raw.components };
      const each = {
        schemas: (s) => this.schema(s),
        responses: (r) => this.response(r),
        parameters: (p) => this.pathStub(p) ?? this.parameter(p),
        requestBodies: (b) => this.body(b),
        headers: (h) => this.parameter(h),
        callbacks: (cb) => (isNode(cb) ? this.pathItems(cb) : cb),
        pathItems: (item) => (isNode(item) ? this.pathItems({ item }).item : item),
      };
      for (const section of COMPONENT_SECTIONS) {
        if (isNode(c[section])) c[section] = this.section(c[section], section, each[section]);
      }
      out.components = c;
    }
    // Pruning one can move another, which the Map then also visits.
    const moved = {};
    for (const [id, { node, prune }] of this.moved) moved[id] = prune(node);
    if (this.moved.size) out[MOVED] = moved;
    if (isNode(out.components)) {
      const c = out.components;
      // A path parameter component that hidden uses pointed at, with nothing left
      // pointing at it, would only keep what they hid in the document.
      if (isNode(c.parameters) && this.stubbed.size) {
        for (let changed = true; changed;) {
          changed = false;
          const used = new Set([...refsIn(out)].map((ref) => this.idOf(ref)));
          for (const name of Object.keys(c.parameters)) {
            const ref = componentId("parameters", name);
            if (!this.stubbed.has(ref) || used.has(ref)) continue;
            delete c.parameters[name];
            changed = true;
          }
        }
      }
    }
    return out;
  }
}

/** Every `$ref` string anywhere in a document. */
function refsIn(doc) {
  const out = new Set();
  const seen = new WeakSet();
  const walk = (v) => {
    if (!v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) return v.forEach(walk);
    if (typeof v.$ref === "string") out.add(v.$ref);
    for (const x of Object.values(v)) walk(x);
  };
  walk(doc);
  return out;
}

/**
 * The path parameters pruneSpec() cuts to their names, one entry per name with
 * where it's used ("GET /v1/voices/{voice_id}"), so the build can say so once.
 */
export function hiddenPathParams(raw, hideExtensions, skipOperation = () => false) {
  if (!hideExtensions.length || !isNode(raw)) return [];
  const pruner = new Pruner(raw, hideExtensions);
  const found = new Map();
  const visit = (list, where) => {
    for (const p of list) {
      const stub = pruner.pathStub(p);
      if (!stub) continue;
      if (!found.has(stub.name)) found.set(stub.name, []);
      const at = found.get(stub.name);
      if (!at.includes(where)) at.push(where);
    }
  };
  for (const key of ["paths", "webhooks", "x-webhooks"]) {
    for (const [route, item] of Object.entries(isNode(raw[key]) ? raw[key] : {})) {
      if (!isNode(item) || pruner.refGone(item)) continue;
      for (const m of METHODS) {
        if (!isNode(item[m]) || pruner.ownFlag(item[m]) || skipOperation(item[m])) continue;
        visit(mergeParameters(item.parameters, item[m].parameters, (p) => pruner.resolve(p)), `${m.toUpperCase()} ${route}`);
      }
    }
  }
  return [...found].map(([name, where]) => ({ name, where }));
}

export function pruneSpec (raw, hideExtensions) {
  if (!hideExtensions.length || !isNode(raw)) return raw;
  return new Pruner(raw, hideExtensions).document();
}

/**
 * One schema's visible part, for a schema with no `$ref`s left (AsyncAPI's are
 * resolved when read): hidden properties and members dropped, its own examples
 * cleaned. Undefined when nothing of it is visible.
 */
export function pruneSchema (schema, hideExtensions) {
  if (!hideExtensions.length || !isNode(schema)) return schema;
  const pruner = new Pruner({}, hideExtensions);
  return pruner.schemaGone(schema) ? undefined : (pruner.schema(schema));
}

/** An example without the keys `schema` (no `$ref`s left) declares hidden. */
export function pruneExample(value, schema, hideExtensions) {
  if (!hideExtensions.length) return value;
  return new Pruner({}, hideExtensions).cleanExample(value, schema);
}
