import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type SpellWords } from "./api";
import { setSpelling } from "./editor/spelling";
import { isString, usePref } from "./prefs";
import { dictionaryFor, systemLanguage } from "./spokenLanguage";

export interface Spelling {
  /** The language of the app's settings, empty for the system's; a project can choose another. */
  language: string;
  /** Empty if there is no dictionary for it. */
  system: string;
  setLanguage: (language: string) => void;
  /** The one in use; empty if there is no dictionary for it. */
  current: string;
  /** What chose it, other than the settings. */
  by: "project" | "document" | null;
  /** Those with a dictionary. */
  languages: string[];
  words: SpellWords;
  /** After the lists changed in another way. */
  reread: () => void;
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

/**
 * `ofProject` is what the project's settings say, and `ofDocument` what the preamble does: empty
 * for a language without a dictionary. `files` is a new object whenever something changed in the project, such as its word list.
 */
export function useSpelling(on: boolean, ofProject: string | null, ofDocument: string | null, files: unknown, fail: (e: unknown) => void): Spelling {
  const [language, setLanguage] = usePref("spelling.language", "", isString);
  const [languages, setLanguages] = useState<string[]>([]);
  const [words, setWords] = useState<SpellWords>({ personal: [], project: [] });
  const system = useMemo(() => systemLanguage(languages, navigator.languages), [languages]);
  const current = ofProject ?? dictionaryFor(ofDocument, language || system);
  const by = ofProject !== null ? "project" : ofDocument !== null ? "document" : null;

  useEffect(() => {
    api.spellLanguages().then(setLanguages, console.error);
  }, []);
  useEffect(() => {
    api.spellWords().then((next) => setWords((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next)), console.error);
  }, [files]);
  useEffect(() => setSpelling({ language: on && current ? current : null, words, onError: fail }), [current, fail, on, words]);

  const change = useCallback((job: Promise<SpellWords>) => void job.then(setWords, fail), [fail]);
  return useMemo(
    () => ({
      language, setLanguage, system, current, by, languages, words,
      reread: () => change(api.spellWords()),
      add: (word, ofProject) => change(api.spellAdd(word, ofProject)),
      remove: (word, ofProject) => change(api.spellRemove(word, ofProject)),
    }),
    [by, change, current, language, languages, setLanguage, system, words],
  );
}
