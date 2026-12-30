// Settings, snippets and preambles as a file, for another computer or someone else.
import { isRecord } from "./prefs";
import { BUILT_IN as PARTS, isParts, newId as newPartId, sameText, type Part } from "./preambleParts";
import { BUILT_IN as SETS, MINE, isIds, isSets, newId as newSetId, type SnippetSet } from "./snippetSets";
import { isSnippets } from "./editor/snippets";

/** What goes along. Not what belongs to one computer, such as sizes, folders, and the programs that run scripts. */
const KEYS = [
  "theme", "look", "look.rows", "look.corners", "look.animations", "look.pills", "font.ui", "font.editor",
  "editor.size", "editor.spacing", "editor.ligatures", "editor.options", "editor.vim", "shortcuts", "live",
  "pdf.side", "pdf.dark", "spelling.language", "snippet.defaults", "preamble.defaults",
];

interface Theme {
  name: string;
  css: string;
}

export interface Choices {
  /** Null for what was never chosen, so that it becomes the default again. */
  settings: Record<string, unknown>;
  sets: SnippetSet[];
  parts: Part[];
  themes: Theme[];
  words: string[];
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function read(store: Store, key: string): unknown {
  try {
    return JSON.parse(store.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function ownSets(store: Store): SnippetSet[] {
  const [sets, old] = [read(store, "snippet.sets"), read(store, "snippets")];
  if (isSets(sets)) return sets;
  // From before there were sets.
  return isSnippets(old) ? [{ id: MINE, name: "My snippets", snippets: old }] : [];
}
const ownParts = (store: Store): Part[] => {
  const parts = read(store, "preamble.parts");
  return isParts(parts) ? parts : [];
};

export const allChoices = (store: Store, themes: Theme[], words: string[]): Choices => ({
  settings: Object.fromEntries(KEYS.map((k) => [k, read(store, k)])),
  sets: ownSets(store).filter((s) => s.snippets.length > 0),
  parts: ownParts(store),
  themes,
  words,
});

export const writeChoices = (some: Partial<Choices>) => `${JSON.stringify({ meranti: 1, ...some }, null, 2)}\n`;

const isTheme = (v: unknown): v is Theme => isRecord(v) && typeof v.css === "string" && typeof v.name === "string";

/** Null if it isn't such a file. What this version doesn't know is left out. */
export function readChoices(text: string): Choices | null {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(file) || typeof file.meranti !== "number") return null;
  const { settings, sets, parts, themes, words } = file;
  return {
    settings: isRecord(settings) ? Object.fromEntries(Object.entries(settings).filter(([k]) => KEYS.includes(k))) : {},
    sets: isSets(sets) ? sets : [],
    parts: isParts(parts) ? parts : [],
    themes: Array.isArray(themes) ? themes.filter(isTheme) : [],
    words: isIds(words) ? words.filter((w) => /^[^#\s][^\r\n]*$/.test(w)) : [],
  };
}

/** Adds what isn't there yet. One that is there with another content stays, and the new one gets another id. */
function merge<T extends { id: string; name: string }>(own: T[], more: T[], same: (a: T, b: T) => boolean, newId: (name: string, taken: T[]) => string, builtIn: readonly T[]) {
  const all = [...own];
  const ids = new Map<string, string>();
  const added: string[] = [];
  for (const m of more) {
    const there = all.find((o) => o.id === m.id) ?? builtIn.find((b) => b.id === m.id);
    const twin = all.find((o) => o.name.replace(/ \d+$/, "") === m.name && same(o, m));
    if (twin || (there && same(there, m))) {
      ids.set(m.id, (twin ?? there!).id);
      continue;
    }
    const taken = new Set(all.map((o) => o.name));
    let name = m.name;
    for (let n = 2; taken.has(name); n++) name = `${m.name} ${n}`;
    const id = there ? newId(name, all) : m.id;
    all.push({ ...m, id, name });
    ids.set(m.id, id);
    added.push(name);
  }
  return { all, ids, added };
}

/** Puts the choices of a file in the place of the ones there are, but adds sets and parts to them. Returns the names of those. */
export function takeChoices(store: Store, { settings, sets, parts }: Choices): string[] {
  const mySets = ownSets(store).filter((s) => s.id !== MINE || s.snippets.length > 0 || !sets.some((o) => o.id === MINE));
  const s = merge(mySets, sets, (a, b) => JSON.stringify(a.snippets) === JSON.stringify(b.snippets), newSetId, SETS);
  const p = merge(ownParts(store), parts, (a, b) => sameText(a.text, b.text), newPartId, PARTS);
  const put = (key: string, value: unknown) => store.setItem(key, JSON.stringify(value));
  if (s.added.length > 0) put("snippet.sets", s.all);
  if (p.added.length > 0) put("preamble.parts", p.all);
  for (const [key, value] of Object.entries(settings)) {
    if (value === null) {
      store.removeItem(key);
      continue;
    }
    const ids = { "snippet.defaults": s.ids, "preamble.defaults": p.ids }[key];
    put(key, ids && isIds(value) ? value.map((id) => ids.get(id) ?? id) : value);
  }
  return [...s.added, ...p.added];
}
