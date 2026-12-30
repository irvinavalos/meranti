import { ask } from "@tauri-apps/plugin-dialog";
import { pick } from "./pick";
import { useEffect, useState, type FormEvent } from "react";
import { api, type Template } from "./api";
import { Dialog } from "./Dialog";
import { Twisty } from "./Icon";
import { readPreamble } from "./preamble";
import { clashesOf, type Part } from "./preambleParts";
import { isRecord, isString, usePref } from "./prefs";
import { recentProjects } from "./session";
import { isIds, toggled } from "./snippetSets";
import type { Preambles } from "./usePreambles";
import type { Snippets } from "./useSnippets";

interface Props {
  snippets: Snippets;
  preambles: Preambles;
  /** Opens a folder as a project, once this is closed. `parts` are to be added to its preamble; null if it isn't new. */
  onOpen: (root: string, parts: Part[] | null) => void;
  onClose: () => void;
}

const LABELS = { title: "Title", author: "Your name", course: "Course" } as const;
const keyOf = (t: Template) => `${t.own ? "own" : "built-in"}:${t.id}`;
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Beside the last project, unless that was a template being changed. */
const nearby = () => {
  const root = recentProjects().map((r) => r.root).find((r) => !/\/io\.github\.irvinavalos\.\w+\/templates\//.test(r));
  return root?.slice(0, root.lastIndexOf("/")) ?? "";
};

export function NewProjectDialog({ snippets, preambles, onOpen, onClose }: Props) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [last, setLast] = usePref("new.template", "built-in:homework", isString);
  const [parent, setParent] = usePref("new.folder", "", isString);
  const [author, setAuthor] = usePref("new.author", "", isString);
  /** Sets the user wants with a template, other than it suggests. */
  const [remembered, setRemembered] = usePref<Record<string, unknown>>("new.snippets", {}, isRecord);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [course, setCourse] = useState("");
  const [changed, setChanged] = useState<string[] | null>(null);
  /** Parts of preambles that the template has no conflict with, and those that are ticked. */
  const [fitting, setFitting] = useState<Part[]>([]);
  const [parts, setParts] = useState<string[] | null>(null);
  const [remember, setRemember] = useState(false);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usualFolder, setUsualFolder] = useState("");
  const folder = parent || nearby() || usualFolder;

  const load = () => api.listTemplates().then((all) => (setTemplates(all), all));
  const fail = (e: unknown) => setError(String(e));
  useEffect(() => void load().catch(fail), []);
  useEffect(() => void api.usualFolder().then((f) => setUsualFolder(f ?? ""), console.error), []);
  const chosen = templates.find((t) => keyOf(t) === last) ?? templates[0];
  const choose = (key: string) => (setLast(key), setChanged(null), setParts(null), setRemember(false), setError(null));

  useEffect(() => {
    if (!chosen) return;
    let stale = false;
    void (async () => {
      const there = await readPreamble("main.tex", new Set(), async () => chosen.main);
      const fit = await Promise.all(preambles.all.map(async (p) => p.text.trim() !== "" && (await clashesOf(p, there)).length === 0));
      if (!stale) setFitting(preambles.all.filter((_, i) => fit[i]));
    })();
    return () => void (stale = true);
  }, [chosen, preambles.all]);
  // The other templates have a preamble that is complete.
  const ticked = parts ?? (chosen && !chosen.own && chosen.id === "blank" ? preambles.defaults : []);

  const usual = (t: Template) => {
    const kept = remembered[keyOf(t)];
    if (isIds(kept)) return kept;
    // Those of the user's own templates were chosen for them; the others are only a start.
    return t.own ? (t.snippets ?? snippets.defaults) : [...new Set([...snippets.defaults, ...(t.snippets ?? [])])];
  };
  const sets = changed ?? (chosen ? usual(chosen) : []);
  const values = { title: title.trim() || name.trim(), author, course };
  const fields = { title: [title, setTitle], author: [author, setAuthor], course: [course, setCourse] } as const;

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    await job().catch(fail);
    setBusy(false);
  };
  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const root = await api.createProject({ id: chosen.id, own: chosen.own }, folder, name, values, same(sets, snippets.defaults) ? null : sets);
      if (remember) setRemembered({ ...remembered, [keyOf(chosen)]: sets });
      onClose();
      onOpen(root, fitting.filter((p) => ticked.includes(p.id)));
    });
  };
  const pickFolder = async () => {
    const picked = await pick({ directory: true, title: "Where the new project goes", defaultPath: folder || undefined });
    if (picked) setParent(picked);
  };
  const fromFile = () => run(async () => {
    const file = await pick({ title: "A document whose preamble you want to use", filters: [{ name: "LaTeX", extensions: ["tex", "ltx"] }] });
    if (!file) return;
    const id = await api.importTemplate(file);
    await load();
    choose(`own:${id}`);
  });
  const change = () => run(async () => {
    let root: string;
    if (chosen.own) root = await api.templateFolder(chosen.id);
    else {
      const taken = new Set(templates.filter((t) => t.own).map((t) => t.id));
      let copy = `My ${chosen.name.toLowerCase()}`;
      for (let n = 2; taken.has(copy); n++) copy = `My ${chosen.name.toLowerCase()} ${n}`;
      root = await api.copyTemplate({ id: chosen.id, own: false }, copy, sets);
      setLast(`own:${copy}`);
    }
    onClose();
    onOpen(root, null);
  });
  const remove = () => run(async () => {
    const yes = await ask(`Move the template ${chosen.name} to the trash? Projects made from it stay as they are.`, { title: "Delete template", kind: "warning", okLabel: "Move to trash", cancelLabel: "Keep" });
    if (!yes) return;
    await api.trashTemplate(chosen.id);
    await load();
    choose("built-in:homework");
  });

  const group = (own: boolean) => templates.filter((t) => t.own === own).map((t) => (
    <button key={keyOf(t)} role="tab" aria-selected={t === chosen} title={t.name} onClick={() => choose(keyOf(t))}>{t.name}</button>
  ));
  return (
    <Dialog
      title="New project"
      onClose={onClose}
      aside={
        <div className="section-tabs templates" role="tablist" aria-label="Templates" aria-orientation="vertical">
          {group(true)}
          {templates.some((t) => t.own) && <hr />}
          {group(false)}
          <button className="shortcuts-link" title="Makes a template of the preamble of any .tex file" disabled={busy} onClick={() => void fromFile()}>Use my own .tex file…</button>
        </div>
      }
    >
      {chosen && (
        <form className="new-project" onSubmit={create}>
          <p className="note">{chosen.about}</p>
          <label className="setting"><span className="grow">Folder name</span><input autoFocus required spellCheck={false} placeholder="algebra-hw1" value={name} onChange={(e) => (setName(e.target.value), setError(null))} /></label>
          <div className="setting">
            <span className="grow">In</span>
            <button type="button" className="outlined pick" title={folder} onClick={() => void pickFolder().catch(fail)}>{folder ? <bdi>{folder}</bdi> : "Choose a folder"}</button>
          </div>
          {chosen.fields.map((f) => {
            const [value, set] = fields[f];
            return <label className="setting" key={f}><span className="grow">{LABELS[f]}</span><input value={value} placeholder={f === "title" ? name || "Homework 1" : ""} onChange={(e) => set(e.target.value)} /></label>;
          })}
          <fieldset aria-label="Snippets">
            <span>Snippets</span>
            {snippets.all.map((s) => (
              <label key={s.id}><input type="checkbox" checked={sets.includes(s.id)} onChange={() => setChanged(toggled(sets, s.id))} /> {s.name}</label>
            ))}
          </fieldset>
          {fitting.length > 0 && (
            <fieldset aria-label="Add to the preamble">
              <span>Add to the preamble</span>
              {fitting.map((p) => (
                <label key={p.id}><input type="checkbox" checked={ticked.includes(p.id)} onChange={() => setParts(toggled(ticked, p.id))} /> {p.name}</label>
              ))}
            </fieldset>
          )}
          {changed && !same(changed, usual(chosen)) && (
            <label className="remember"><input type="checkbox" checked={remember} onChange={() => setRemember(!remember)} /> Always use these snippets with this template</label>
          )}
          <button type="button" className="look" aria-expanded={looking} onClick={() => setLooking(!looking)}><Twisty open={looking} /> Look at the LaTeX</button>
          {looking && <pre>{chosen.main}</pre>}
          {error && <p className="note error" role="alert">{error}</p>}
          <div className="actions end">
            {chosen.own && <button type="button" className="outlined" disabled={busy} onClick={() => void remove()}>Delete template</button>}
            <button type="button" className="outlined" disabled={busy} title={chosen.own ? "Opens the template like a project" : "Makes a copy that is yours, and opens it like a project"} onClick={() => void change()}>{chosen.own ? "Edit template" : "Make my own version"}</button>
            <button className="primary" disabled={busy || !name.trim() || !folder}>Create</button>
          </div>
        </form>
      )}
      {!chosen && error && <p className="note error" role="alert">{error}</p>}
    </Dialog>
  );
}
