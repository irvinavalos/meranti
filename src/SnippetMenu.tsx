import { useEffect, useRef, type KeyboardEvent } from "react";
import { Icon } from "./Icon";
import { overview, toggled } from "./snippetSets";
import type { Snippets } from "./useSnippets";

/** Which sets are on, in the status bar. */
export function SnippetButton({ of, open, onClick }: { of: Snippets; open: boolean; onClick: () => void }) {
  // An empty one, as the user's own is at first, gives nothing to type.
  const on = overview(of.ofProject ?? of.defaults, of.all).on.filter((s) => s.snippets.length > 0);
  return (
    <button
      className="snippet-button"
      aria-haspopup="menu"
      aria-expanded={open}
      title={on.length ? `Snippets that are on: ${on.map((s) => s.name).join(", ")}` : "No snippets are on"}
      // An open menu keeps the focus, and so closes by the click rather than before it.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      Snippets: {on.length || "none"}
    </button>
  );
}

interface Props {
  of: Snippets;
  project: string;
  /** To the settings, at one set if it is named. */
  onSettings: (set?: string) => void;
  /** With `back` if the user went back by the keyboard. */
  onClose: (back: boolean) => void;
}

/** The sets of snippets, to turn on and off in this project. It stays open meanwhile. */
export function SnippetMenu({ of, project, onSettings, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const ids = of.ofProject ?? of.defaults;
  const { missing, twice } = overview(ids, of.all);
  // Above its button, wherever that is now.
  const button = document.querySelector(".snippet-button")?.getBoundingClientRect();
  const place = { right: Math.max(4, innerWidth - (button?.right ?? innerWidth)), bottom: innerHeight - (button?.top ?? innerHeight) + 6 };
  useEffect(() => ref.current!.querySelector("button")?.focus(), []);
  const onKey = (e: KeyboardEvent) => {
    const row = document.activeElement?.closest(".set-row");
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === "Escape" || e.key === "Tab") onClose(true);
    else if (step) {
      const all = [...ref.current!.querySelectorAll<HTMLElement>("[data-row]")];
      const at = all.indexOf((row?.querySelector("[data-row]") ?? document.activeElement) as HTMLElement);
      all[(at + step + all.length) % all.length].focus();
    } else if (row && e.key === "ArrowRight") row.querySelector<HTMLElement>(".tool")!.focus();
    else if (row && e.key === "ArrowLeft") row.querySelector<HTMLElement>("[data-row]")!.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const leave = (set?: string) => (onClose(false), onSettings(set));
  return (
    <div
      ref={ref}
      className="menu snippet-menu"
      role="menu"
      aria-label={`Snippets in ${project}`}
      style={place}
      onKeyDown={onKey}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onClose(false)}
      onMouseDown={(e) => e.preventDefault()}
    >
      <p className="note">{of.ofProject ? `Snippets in ${project}` : `Snippets in ${project}, as by default`}</p>
      {of.all.map((s) => (
        <div className="set-row" key={s.id}>
          <button data-row role="menuitemcheckbox" aria-checked={ids.includes(s.id)} onClick={() => of.setOfProject(toggled(ids, s.id))}>
            <span className="tick">{ids.includes(s.id) && <Icon name="tick" size={12} />}</span>
            <span className="grow">{s.name || "Without a name"}</span>
            <span className="where">{s.snippets.length}</span>
          </button>
          <button className="tool" role="menuitem" aria-label={`See the snippets of ${s.name}`} title="See its snippets" onClick={() => leave(s.id)}><Icon name="chevron" size={12} /></button>
        </div>
      ))}
      {(missing.length > 0 || twice.length > 0) && (
        <button data-row role="menuitem" className="apart" onClick={() => leave()}>
          <span className="tick warning"><Icon name="warning" size={12} /></span>
          <span className="grow">
            {missing.length > 0 ? `Not on this computer: ${missing.join(", ")}` : `In two sets: ${twice.slice(0, 3).join(", ")}${twice.length > 3 ? "…" : ""}`}
          </span>
        </button>
      )}
      <button data-row role="menuitem" className="apart" onClick={() => leave(of.add("New set", []))}>
        <span className="tick"><Icon name="plus" size={12} /></span> New set of your own
      </button>
      {of.ofProject && (
        <button data-row role="menuitem" title="Forget the choice made for this project" onClick={() => of.setOfProject(null)}>
          <span className="tick"><Icon name="undo" size={12} /></span> Use the default sets
        </button>
      )}
      <button data-row role="menuitem" onClick={() => leave()}>
        <span className="tick"><Icon name="settings" size={12} /></span> All snippet settings
      </button>
    </div>
  );
}
