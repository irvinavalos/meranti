import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type SpellWords } from "./api";
import { setSpelling } from "./editor/spelling";
import { isString, usePref } from "./prefs";

export interface Spelling {
  /** The language of the app's settings; a project can choose another. */
  language: string;
  setLanguage: (language: string) => void;
  /** The one in use. */
  current: string;
  /** Those with a dictionary. */
  languages: string[];
  words: SpellWords;
  add: (word: string, ofProject: boolean) => void;
  remove: (word: string, ofProject: boolean) => void;
}

const names = new Intl.DisplayNames(["en"], { type: "language" });

/** Like "British English", or the code itself for one that has no name. */
export function languageName(code: string): string {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** `files` is a new object whenever something changed in the project, such as its word list. */
export function useSpelling(on: boolean, ofProject: string | null, files: unknown, fail: (e: unknown) => void): Spelling {
  const [language, setLanguage] = usePref("spelling.language", "en-US", isString);
  const [languages, setLanguages] = useState<string[]>([]);
  const [words, setWords] = useState<SpellWords>({ personal: [], project: [] });
  const current = ofProject ?? language;

  useEffect(() => {
    api.spellLanguages().then(setLanguages, console.error);
  }, []);
  useEffect(() => {
    api.spellWords().then((next) => setWords((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next)), console.error);
  }, [files]);
  useEffect(() => setSpelling({ language: on ? current : null, words, onError: fail }), [current, fail, on, words]);

  const change = useCallback((job: Promise<SpellWords>) => void job.then(setWords, fail), [fail]);
  return useMemo(
    () => ({
      language, setLanguage, current, languages, words,
      add: (word, ofProject) => change(api.spellAdd(word, ofProject)),
      remove: (word, ofProject) => change(api.spellRemove(word, ofProject)),
    }),
    [change, current, language, languages, setLanguage, words],
  );
}
