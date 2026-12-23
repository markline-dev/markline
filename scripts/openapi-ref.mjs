/**
 * Where a local `$ref` points: one rule for the pages (lib/openapi.ts), the events
 * (openapi-events.mjs) and the pruner (openapi-prune.mjs). They have to agree: a
 * `$ref` the pages follow and the pruner can't would show what it hides. Plain JS;
 * its types are openapi-ref.d.mts.
 */
const own = (node, key) => Object.prototype.hasOwnProperty.call(node, key);

/** A `$ref` segment as a key: `~1` is `/` and `~0` is `~`, in that order. */
const unescape = (part) => part.replace(/~1/g, "/").replace(/~0/g, "~");

/** A key as a `$ref` segment. */
export const escapeKey = (key) => key.replace(/~/g, "~0").replace(/\//g, "~1");

function percentDecoded(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The key of `node` a segment names: an object's own key, or a list's index. */
function keyOf(node, part) {
  if (!node || typeof node !== "object") return undefined;
  // As written first, then percent-decoded, as `{id}` is often written `%7Bid%7D`.
  const key = [unescape(part), unescape(percentDecoded(part))].find((k) => own(node, k));
  return Array.isArray(node) && !/^(0|[1-9]\d*)$/.test(key ?? "") ? undefined : key;
}

/**
 * The node a `$ref` string points at, without following one it may hold, as
 * `{ node, keys }`: the keys leading to it. Undefined when there's nothing there.
 */
export function findRef(root, ref) {
  const keys = [];
  let node = root;
  for (const part of ref.replace(/^#\//, "").split("/")) {
    const key = keyOf(node, part);
    if (key === undefined) return undefined;
    keys.push(key);
    node = node[key];
  }
  return { node, keys };
}
