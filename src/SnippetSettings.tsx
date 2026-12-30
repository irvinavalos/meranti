import { ask } from "@tauri-apps/plugin-dialog";
import { Fragment, useEffect, useRef, useState } from "react";
import type { EditorOptions } from "./editor/options";
import { Twisty } from "./Icon";
import { SnippetList } from "./SnippetList";
import { chosen, clashes, prefer, toggled, type SnippetSet } from "./snippetSets";
import type { Snippets } from "./useSnippets";
import type { ChoiceFiles } from "./useChoiceFiles";

const count = (n: number) => `${n} snippet${n === 1 ? "" : "s"}`;

/** `project` is null without one, or if its settings can't be changed. */
export function SnippetSettings({ of, files, first, project, needs, onNeeds }: { of: Snippets; files: ChoiceFiles; /** Set to begin with, unfolded. */ first?: string; project: string | null; needs: EditorOptions["needs"]; onNeeds: (needs: EditorOptions["needs"]) => void }) {
  const [open, setOpen] = useState<string | null>(first ?? null);
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => {
    // Once the dialog has opened, which moves the focus.
    const timer = setTimeout(() => {
      const set = first && table.current?.querySelector(".set");
      if (!set) return;
      set.closest("tr")!.previousElementSibling!.scrollIntoView({ block: "start" });
      // One that was just made still needs a name.
      if (of.own.find((s) => s.id === first)?.snippets.length === 0) set.querySelector("input")?.select();
    });
    return () => clearTimeout(timer);
  }, []);
  const on = of.ofProject ?? of.defaults;
  const setOn = of.ofProject ? of.setOfProject : of.setDefaults;
  const missing = on.filter((id) => !of.all.some((s) => s.id === id));
  const isOwn = (id: string) => of.own.some((s) => s.id === id);

  const remove = async ({ id, name, snippets }: SnippetSet) => {
    const yes = snippets.length === 0 || (await ask(`Delete the set ${name}, with ${count(snippets.length)}?`, { title: "Delete set", kind: "warning", okLabel: "Delete", cancelLabel: "Keep" }));
    if (yes) of.remove(id);
  };
  const row = (s: SnippetSet) => (
    <Fragment key={s.id}>
      <tr>
        <th scope="row">
          <button aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
            <Twisty open={open === s.id} /> {s.name || "Without a name"} <span className="note">{s.snippets.length}</span>
          </button>
        </th>
        {project && (
          <td>
            <input type="checkbox" aria-label={`${s.name} in ${project}`} checked={on.includes(s.id)} onChange={() => of.setOfProject(toggled(on, s.id))} />
          </td>
        )}
        <td>
          <input type="checkbox" aria-label={`${s.name} by default`} checked={of.defaults.includes(s.id)} onChange={() => of.setDefaults(toggled(of.defaults, s.id))} />
        </td>
      </tr>
      {open === s.id && (
        <tr>
          <td colSpan={project ? 3 : 2} className="set">
            {isOwn(s.id) ? (
              <>
                <input aria-label="Name of the set" placeholder="Name of the set" value={s.name} onChange={(e) => of.change(s.id, { name: e.target.value })} />
                <SnippetList snippets={s.snippets} onChange={(snippets) => of.change(s.id, { snippets })} onDelete={() => void remove(s)} onSave={() => void files.save({ sets: [s] }, s.name)} />
              </>
            ) : (
              <>
                <dl>
                  {s.snippets.map(({ name, text }) => (
                    <div key={name}><dt>{name}</dt><dd>{text.replace(/\$\{\d:([^{}\n]*)\}/g, "$1").replace(/\$\{\d\}/g, "")}</dd></div>
                  ))}
                </dl>
                <button className="outlined" title="Meranti's own sets can't be changed, but a copy can" onClick={() => setOpen(of.add(`${s.name} (mine)`, s.snippets, s.id))}>Copy it to change it</button>
              </>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  );
  return (
    <>
      <p className="note">
        In a .tex file, type a snippet's name and press Tab.
        {project && (of.ofProject ? ` ${project} has its own choice of sets, kept in meranti.toml.` : ` ${project} uses the default sets until you choose others for it.`)}
      </p>
      <table className="sets" ref={table}>
        <thead>
          <tr>
            <th scope="col">Set</th>
            {project && <th scope="col">This project</th>}
            <th scope="col">By default</th>
          </tr>
        </thead>
        <tbody>{of.all.map(row)}</tbody>
      </table>
      {clashes(chosen(on, of.all)).map(({ winner, loser, names }) => (
        <div className="setting" key={`${winner.id} ${loser.id}`}>
          <span className="grow">
            {names.slice(0, 5).join(", ")}{names.length > 5 && ` and ${names.length - 5} more`} {names.length === 1 ? "is" : "are"} in two sets
            <span className="note">{winner.name} is used before {loser.name}.</span>
          </span>
          <button className="outlined" onClick={() => setOn(prefer(on, loser.id, winner.id))}>Use {loser.name}</button>
        </div>
      ))}
      {missing.length > 0 && (
        <div className="setting">
          <span className="grow">Not on this computer: {missing.join(", ")}<span className="note">{of.ofProject ? "The project" : "Your default"} asks for sets that were deleted, or made elsewhere.</span></span>
          <button className="outlined" onClick={() => setOn(on.filter((id) => !missing.includes(id)))}>Forget them</button>
        </div>
      )}
      <label className="setting">
        <span className="grow">
          When the preamble lacks a package
          <span className="note">For a snippet that needs one. You are always told, and can undo it.</span>
        </span>
        <select value={needs} onChange={(e) => onNeeds(e.target.value as EditorOptions["needs"])}>
          <option value="add">Add it</option>
          <option value="ask">Ask me</option>
        </select>
      </label>
      <div className="actions">
        <button className="outlined" onClick={() => setOpen(of.add("New set", []))}>New set</button>
        <button className="outlined" title="Sets that were saved as a file with Meranti" onClick={() => void files.load()}>Add saved sets…</button>
        {project && of.ofProject && <button className="outlined" onClick={() => of.setOfProject(null)}>Use the default sets here</button>}
      </div>
    </>
  );
}
