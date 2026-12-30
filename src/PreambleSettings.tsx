import { ask } from "@tauri-apps/plugin-dialog";
import { pick } from "./pick";
import { Fragment, useEffect, useState } from "react";
import { api } from "./api";
import { Twisty } from "./Icon";
import { partOf, sameText, type Part } from "./preambleParts";
import type { Preambles } from "./usePreambles";
import type { ChoiceFiles } from "./useChoiceFiles";

/** What can be done with the parts of the open project. */
export interface ProjectParts {
  name: string;
  main: string;
  /** Those that the main file loads, as they are in the project. */
  used: () => Promise<Pick<Part, "id" | "text">[]>;
  add: (parts: Part[]) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Puts this text in the project's file of the part. */
  replace: (part: Part) => Promise<void>;
}

/** `project` is null without one, or if it has no main file. */
export function PreambleSettings({ of, project, files }: { of: Preambles; project: ProjectParts | null; files: ChoiceFiles }) {
  const [open, setOpen] = useState<string | null>(null);
  const [used, setUsed] = useState<Pick<Part, "id" | "text">[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isOwn = (id: string) => of.own.some((p) => p.id === id);
  const inProject = (id: string) => used.find((u) => u.id === id);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await job();
      if (project) setUsed(await project.used());
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };
  useEffect(() => void run(async () => {}), [project?.name, project?.main]);

  const fromFile = () => run(async () => {
    const file = await pick({ title: "A file whose preamble you want to use", filters: [{ name: "LaTeX", extensions: ["tex", "ltx", "sty"] }] });
    if (!file) return;
    const { text, packages } = await api.readPreamble(file);
    const [name, folder] = file.split(/[/\\]/).reverse();
    const stem = name.replace(/\.\w+$/, "");
    // Every other file is called main.
    setOpen(of.add(stem === "main" && folder ? folder : stem, partOf(name, text)));
    if (packages.length > 0) setNote(`It loads ${packages.join(", ")}, which ${packages.length === 1 ? "isn't" : "aren't"} part of it. Copy ${packages.length === 1 ? "that file" : "those files"} beside the main file of each project that uses it.`);
  });
  const remove = async (p: Part) => {
    const yes = !p.text.trim() || (await ask(`Delete the part ${p.name || "without a name"}? Projects that use it keep their copy.`, { title: "Delete part", kind: "warning", okLabel: "Delete", cancelLabel: "Keep" }));
    if (yes) of.remove(p.id);
  };
  const replace = (p: Part) => run(async () => {
    const yes = await ask(`Replace preamble/${p.id}.tex in ${project!.name} with the text from your settings? What was changed in the project's file goes with it.`, { title: "Replace the project's copy", kind: "warning", okLabel: "Replace", cancelLabel: "Cancel" });
    if (yes) await project!.replace(p);
  });

  // By their place, as the id of a new one changes while it is worked on.
  const row = (p: Part, i: number) => (
    <Fragment key={i}>
      <tr>
        <th scope="row">
          <button aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
            <Twisty open={open === p.id} /> {p.name || "Without a name"}
          </button>
        </th>
        {project && (
          <td>
            <input type="checkbox" aria-label={`${p.name} in ${project.name}`} disabled={busy || (!inProject(p.id) && !p.text.trim())} checked={!!inProject(p.id)} onChange={() => void run(() => (inProject(p.id) ? project.remove(p.id) : project.add([p])))} />
          </td>
        )}
        <td>
          <input type="checkbox" aria-label={`${p.name} in new projects`} checked={of.defaults.includes(p.id)} onChange={() => of.toggleDefault(p.id)} />
        </td>
      </tr>
      {open === p.id && (
        <tr>
          <td colSpan={project ? 3 : 2} className="set">
            {isOwn(p.id) ? (
              <>
                <input aria-label="Name of the part" placeholder="Name of the part" value={p.name} onChange={(e) => of.change(p.id, { name: e.target.value })} onBlur={() => !inProject(p.id) && setOpen(of.settle(p.id))} />
                <textarea aria-label="LaTeX of the part" className="part" spellCheck={false} rows={Math.min(18, Math.max(5, p.text.split("\n").length))} placeholder={"\\usepackage{…}\n\\newcommand{…}{…}"} value={p.text} onChange={(e) => of.change(p.id, { text: e.target.value })} />
                <button className="outlined" onClick={() => void remove(p)}>Delete part</button>
                {p.text.trim() && <button className="outlined" title="To take it to another computer, or give it to someone" onClick={() => void files.save({ parts: [p] }, p.name)}>Save as a file…</button>}
              </>
            ) : (
              <>
                <pre className="part">{p.text.trim()}</pre>
                <button className="outlined" title="Meranti's own parts can't be changed, but a copy can" onClick={() => setOpen(of.add(`${p.name} (mine)`, p.text))}>Copy it to change it</button>
              </>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  );
  const changed = of.all.filter((p) => inProject(p.id) && !sameText(inProject(p.id)!.text, p.text));
  const elsewhere = used.filter((u) => !of.all.some((p) => p.id === u.id));
  return (
    <>
      <p className="note">
        Parts to build a preamble from. {project
          ? `One that is on in ${project.name} is a file in its folder “preamble”, which ${project.main} loads. So the project also works without Meranti.`
          : "Open a project to use them in it."}
      </p>
      <div className="actions">
        <button className="outlined" disabled={busy} title="Takes the preamble of a .tex file, or a simple .sty file" onClick={() => void fromFile()}>Import from a file…</button>
        <button className="outlined" onClick={() => setOpen(of.add("New part", ""))}>New part</button>
        <button className="outlined" title="Parts that were saved as a file with Meranti" onClick={() => void files.load()}>Add saved parts…</button>
      </div>
      {project && changed.map((p) => (
        <div className="setting" key={p.id}>
          <span className="grow">
            {p.name} is different in {project.name}
            <span className="note">The project has a copy of its own, which stays as it is when you change yours.</span>
          </span>
          {isOwn(p.id) && <button className="outlined" disabled={busy} title="Puts the project's text in your settings" onClick={() => of.change(p.id, { text: inProject(p.id)!.text })}>Keep the project's</button>}
          <button className="outlined" disabled={busy} title="Puts the text of your settings in the project" onClick={() => void replace(p)}>Update the project</button>
        </div>
      ))}
      {project && elsewhere.map((u) => (
        <div className="setting" key={u.id}>
          <span className="grow">preamble/{u.id}.tex is only in {project.name}</span>
          <button className="outlined" disabled={busy || !u.text.trim()} onClick={() => setOpen(of.add(u.id, u.text, u.id))}>Add it to my parts</button>
        </div>
      ))}
      {note && <p className="note" role="status">{note}</p>}
      {error && <p className="note error" role="alert">{error}</p>}
      <table className="sets">
        <thead>
          <tr>
            <th scope="col">Part</th>
            {project && <th scope="col">This project</th>}
            <th scope="col" title="Ticked for new projects that start from a blank page">New projects</th>
          </tr>
        </thead>
        <tbody>{of.all.map(row)}</tbody>
      </table>
    </>
  );
}
