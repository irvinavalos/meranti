import { ask } from "@tauri-apps/plugin-dialog";
import { useRef } from "react";
import { isUsable, type Snippet } from "./editor/snippets";
import { Icon } from "./Icon";

/** The snippets of one set, to change. */
export function SnippetList({ snippets, onChange, onDelete, onSave }: { snippets: Snippet[]; onChange: (next: Snippet[]) => void; onDelete: () => void; onSave: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  const change = (at: number, part: Partial<Snippet>) => onChange(snippets.map((s, i) => (i === at ? { ...s, ...part } : s)));
  const add = () => {
    onChange([...snippets, { name: "", text: "" }]);
    setTimeout(() => list.current?.querySelector<HTMLElement>("li:last-child input")?.focus());
  };
  const remove = async (at: number) => {
    const { name, text } = snippets[at];
    const yes = !text || (await ask(`Delete the snippet ${name || "without a name"}?`, { title: "Delete snippet", kind: "warning", okLabel: "Delete", cancelLabel: "Keep" }));
    if (yes) onChange(snippets.filter((_, i) => i !== at));
  };
  return (
    <>
      <p className="note">
        <code>{"${1}"}</code> and <code>{"${2:text}"}</code> are places to fill in; Tab goes to the next. <code>{"${0}"}</code> is where the cursor ends up.
      </p>
      <ul className="snippets" ref={list}>
        {snippets.map((s, i) => (
          <li key={i}>
            <div>
              <input aria-label="Name" placeholder="Name" spellCheck={false} value={s.name} onChange={(e) => change(i, { name: e.target.value })} />
              <button className="tool" aria-label={`Delete ${s.name || "snippet"}`} onClick={() => void remove(i)}><Icon name="close" size={12} /></button>
            </div>
            <textarea aria-label="Text" placeholder={"\\begin{theorem}\n\t${1}\n\\end{theorem}"} spellCheck={false} rows={Math.min(12, Math.max(3, s.text.split("\n").length))} value={s.text} onChange={(e) => change(i, { text: e.target.value })} />
            {s.name && s.text && !isUsable(s) && <p className="note error">The name can't have spaces in it.</p>}
            {snippets.findIndex((other) => other.name === s.name) < i && s.name && <p className="note error">Another snippet has this name, and is used.</p>}
          </li>
        ))}
      </ul>
      <div className="actions">
        <button className="outlined" onClick={add}>Add a snippet</button>
        <button className="outlined" onClick={onDelete}>Delete this set</button>
        {snippets.length > 0 && <button className="outlined" title="To take it to another computer, or give it to someone" onClick={onSave}>Save as a file…</button>}
      </div>
    </>
  );
}
