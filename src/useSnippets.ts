import { useMemo } from "react";
import type { Settings } from "./api";
import { isSnippets, setSnippets, type Snippet } from "./editor/snippets";
import { usePref } from "./prefs";
import { BUILT_IN, MINE, active, chosen, isIds, isSets, newId, toggled, type SnippetSet } from "./snippetSets";

const NONE: Snippet[] = [];
const FIRST = [MINE, "logic", "maths"];

export interface Snippets {
  /** The user's sets, then those of Meranti. */
  all: SnippetSet[];
  own: SnippetSet[];
  /** On in the open project, in the order in which they win; null if it has no choice of its own. */
  ofProject: string[] | null;
  setOfProject: (ids: string[] | null) => void;
  /** On wherever nothing else was chosen. */
  defaults: string[];
  setDefaults: (ids: string[]) => void;
  /** What Tab and the palette offer now. */
  active: ReturnType<typeof active>;
  /** Makes a set and turns it on here, in place of another. Returns its id. */
  add: (name: string, snippets: Snippet[], instead?: string) => string;
  change: (id: string, part: Partial<Omit<SnippetSet, "id">>) => void;
  remove: (id: string) => void;
}

export function useSnippets(settings: Settings | null, onSettings: (next: Settings) => void): Snippets {
  // From before there were sets.
  const [old] = usePref("snippets", NONE, isSnippets);
  const first = useMemo(() => [{ id: MINE, name: "My snippets", snippets: old }], [old]);
  const [own, setOwn] = usePref<SnippetSet[]>("snippet.sets", first, isSets);
  const [defaults, setDefaults] = usePref("snippet.defaults", FIRST, isIds);
  const ofProject = settings?.snippets ?? null;
  const all = useMemo(() => [...own, ...BUILT_IN], [own]);
  const on = useMemo(() => {
    const found = active(chosen(ofProject ?? defaults, all));
    setSnippets(found);
    return found;
  }, [all, defaults, ofProject]);
  const setOfProject = (snippets: string[] | null) => settings && onSettings({ ...settings, snippets });
  return {
    all, own, ofProject, setOfProject, defaults, setDefaults, active: on,
    add: (name, snippets, instead) => {
      const id = newId(name, own);
      const swap = (ids: string[]) => toggled(ids.filter((other) => other !== instead), id);
      setOwn([...own, { id, name, snippets }]);
      if (ofProject) setOfProject(swap(ofProject));
      else setDefaults(swap(defaults));
      return id;
    },
    change: (id, part) => setOwn(own.map((s) => (s.id === id ? { ...s, ...part } : s))),
    remove: (id) => {
      setOwn(own.filter((s) => s.id !== id));
      setDefaults(defaults.filter((d) => d !== id));
      if (ofProject?.includes(id)) setOfProject(ofProject.filter((o) => o !== id));
    },
  };
}
