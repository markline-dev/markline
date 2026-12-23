"use client";

import Link from "next/link";
import { useState } from "react";
import type { NavOp, NavParent, NavSection, NavTreeNode } from "@/lib/apiref-view";

/**
 * The API sidebar on a per-operation page, so a deep link keeps the menu.
 * Same tree and look as the tag page's sidebar (markline-apiref.tsx), but the
 * active resource lists its operations as links to their own pages (there are
 * no in-page sections to jump to here). Scoped as .ml-apinav, not .ml-apiref:
 * site-nav.tsx and the Ask AI panel's CSS take .ml-apiref for the tag page.
 */
export function OpNav({ sections, base, currentOpId }: { sections: NavSection[]; base: string; currentOpId: string }) {
  return (
    <nav className="ml-apinav api-op-navcol" aria-label="API reference">
      {/* Scrim behind the mobile drawer (body.docnav-open), closes it. */}
      <div className="docnav-scrim" onClick={() => document.body.classList.remove("docnav-open")} />
      <div className="api-side">
        {sections.map((sec, i) => (
          <div className="api-section" key={sec.title ?? `__rest-${i}`}>
            {sec.title && <div className="api-section-cap">{sec.title}</div>}
            {sec.nav.map((n) => (
              <OpNavNode key={n.slug} node={n} base={base} currentOpId={currentOpId} />
            ))}
          </div>
        ))}
      </div>
    </nav>
  );
}

function OpNavNode({ node, base, currentOpId }: { node: NavTreeNode; base: string; currentOpId: string }) {
  if (node.kind === "group") return <OpNavParent node={node} base={base} currentOpId={currentOpId} />;

  if (!node.active) {
    return (
      <div className="api-grp dim">
        <Link className="gt" href={`${base}/${node.slug}`} style={{ textDecoration: "none" }}>
          {node.name}
          <Chev d="m9 6 6 6-6 6" />
        </Link>
      </div>
    );
  }
  return (
    <div className="api-grp">
      <Link className="gt on" href={`${base}/${node.slug}`} style={{ fontWeight: 600, textDecoration: "none" }}>
        {node.name}
        <Chev d="m6 9 6 6 6-6" />
      </Link>
      <OpLinks ops={node.ops} base={base} currentOpId={currentOpId} />
    </div>
  );
}

/** The active tag's operations, each a link to its own page. */
function OpLinks({ ops, base, currentOpId }: { ops: NavOp[]; base: string; currentOpId: string }) {
  return (
    <div className="api-sub-nav">
      {ops.filter((o) => o.opId && !o.evt).map((o) => (
        <Link
          key={o.opId}
          href={`${base}/${o.opId}`}
          className={o.opId === currentOpId ? "on" : undefined}
          aria-current={o.opId === currentOpId ? "page" : undefined}
        >
          {o.verb && <span className={`verb ${o.verb.toLowerCase()}`}>{o.verb}</span>}
          <span className={o.deprecated ? "nm dep" : "nm"}>{o.name}</span>
          {o.streaming && <span className="stream" title="Streams its response">STREAM</span>}
        </Link>
      ))}
    </div>
  );
}

/** A parent group: an accordion of nested resources, open when it holds the
 *  current one or is its tag. The chevron always points right; CSS turns it
 *  when open. */
function OpNavParent({ node, base, currentOpId }: { node: NavParent; base: string; currentOpId: string }) {
  const [open, setOpen] = useState(node.expanded);
  const chevron = <Chev d="m9 6 6 6-6 6" />;
  return (
    <div className={`api-grp api-parent${open ? " open" : ""}${node.active ? " on" : ""}`}>
      {node.tag ? (
        <Link className="gt" href={`${base}/${node.slug}`} style={{ textDecoration: "none" }}>
          {node.name}
          <button
            type="button"
            className="gt-toggle"
            aria-label={open ? "Collapse" : "Expand"}
            onClick={(e) => { e.preventDefault(); setOpen((o) => !o); }}
          >
            {chevron}
          </button>
        </Link>
      ) : (
        <button type="button" className="gt" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {node.name}
          {chevron}
        </button>
      )}
      {open && (
        <div className="api-grp-children">
          {/* The group is the current operation's own tag: its operations first. */}
          {node.ops && <OpLinks ops={node.ops} base={base} currentOpId={currentOpId} />}
          {node.children.map((c) => (
            <OpNavNode key={c.slug} node={c} base={base} currentOpId={currentOpId} />
          ))}
        </div>
      )}
    </div>
  );
}

function Chev({ d }: { d: string }) {
  return (
    <svg className="chev" width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
