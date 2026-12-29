import { useMemo } from "react";
import { usePref } from "./prefs";
import { BUILT_IN, isParts, newId, type Part } from "./preambleParts";
import { isIds, toggled } from "./snippetSets";

const NO_PARTS: Part[] = [];
const NO_IDS: string[] = [];

export interface Preambles {
  /** The user's parts, then those of Meranti. */
  all: Part[];
  own: Part[];
  /** Ticked for a new project that starts from a blank page. */
  defaults: string[];
  toggleDefault: (id: string) => void;
  /** Returns its id: the one given, if it is free. */
  add: (name: string, text: string, id?: string) => string;
  change: (id: string, part: Partial<Omit<Part, "id">>) => void;
  /** Gives one that was just made an id like its name. Returns the id it has then. */
  settle: (id: string) => string;
  remove: (id: string) => void;
}

export function usePreambles(): Preambles {
  const [own, setOwn] = usePref("preamble.parts", NO_PARTS, isParts);
  const [defaults, setDefaults] = usePref("preamble.defaults", NO_IDS, isIds);
  const all = useMemo(() => [...own, ...BUILT_IN], [own]);
  return {
    all, own, defaults,
    toggleDefault: (id) => setDefaults(toggled(defaults, id)),
    add: (name, text, wanted) => {
      const id = wanted && !all.some((p) => p.id === wanted) ? wanted : newId(name, own);
      setOwn([...own, { id, name, text }]);
      return id;
    },
    change: (id, part) => setOwn(own.map((p) => (p.id === id ? { ...p, ...part } : p))),
    settle: (id) => {
      const part = own.find((p) => p.id === id);
      if (!part?.name.trim() || !/^new-part(?:-\d+)?$/.test(id)) return id;
      const next = newId(part.name, own.filter((p) => p !== part));
      setOwn(own.map((p) => (p === part ? { ...p, id: next } : p)));
      setDefaults(defaults.map((d) => (d === id ? next : d)));
      return next;
    },
    remove: (id) => {
      setOwn(own.filter((p) => p.id !== id));
      setDefaults(defaults.filter((d) => d !== id));
    },
  };
}
