import { useState } from "react";
import type { Entry } from "./api";

interface Props {
  entries: Entry[];
  active: string | null;
  dirty: ReadonlySet<string>;
  onOpen: (path: string) => void;
}

function Node({ entry, depth, ...rest }: { entry: Entry; depth: number } & Omit<Props, "entries">) {
  const [open, setOpen] = useState(depth === 0);
  const pad = { paddingLeft: 10 + depth * 14 };
  if (entry.children) {
    return (
      <li>
        <button className="row" style={pad} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="twisty">{open ? "▾" : "▸"}</span>
          {entry.name}
        </button>
        {open && (
          <ul>
            {entry.children.map((c) => (
              <Node key={c.path} entry={c} depth={depth + 1} {...rest} />
            ))}
          </ul>
        )}
      </li>
    );
  }
  return (
    <li>
      <button
        className={"row" + (entry.path === rest.active ? " active" : "")}
        style={pad}
        onClick={() => rest.onOpen(entry.path)}
      >
        <span className="twisty" />
        {entry.name}
        {rest.dirty.has(entry.path) && <span className="dot" title="Unsaved changes" />}
      </button>
    </li>
  );
}

export function FileTree({ entries, ...rest }: Props) {
  return (
    <ul className="tree">
      {entries.map((e) => (
        <Node key={e.path} entry={e} depth={0} {...rest} />
      ))}
    </ul>
  );
}
