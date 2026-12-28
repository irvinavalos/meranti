import type { OutlineItem } from "./api";
import { Twisty } from "./Icon";

interface Props {
  /** Null while loading. */
  items: OutlineItem[] | null;
  open: boolean;
  /** Line of the heading that the cursor is under. */
  current: number | undefined;
  onToggle: () => void;
  onJump: (line: number) => void;
}

function Items({ items, depth, current, onJump }: { items: OutlineItem[]; depth: number } & Pick<Props, "current" | "onJump">) {
  return (
    <ul>
      {items.map((item, i) => (
        <li key={i}>
          <button className={"row" + (item.line === current ? " active" : "")} aria-current={item.line === current || undefined} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => onJump(item.line)}>
            <span className="grow" title={item.name}>
              {item.name}
              {item.detail && <span className="where"> {item.detail}</span>}
            </span>
          </button>
          {item.children.length > 0 && <Items items={item.children} depth={depth + 1} current={current} onJump={onJump} />}
        </li>
      ))}
    </ul>
  );
}

export function Outline({ items, open, current, onToggle, onJump }: Props) {
  return (
    <section className={"outline" + (open ? " open" : "")} aria-label="Outline">
      <button className="row" aria-expanded={open} onClick={onToggle}>
        <Twisty open={open} />
        Outline
      </button>
      {open && items && (
        <div className="outline-items">
          {items.length > 0 ? (
            <Items items={items} depth={0} current={current} onJump={onJump} />
          ) : (
            <p className="hint where">No headings in this file.</p>
          )}
        </div>
      )}
    </section>
  );
}
