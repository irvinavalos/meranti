// Colours and indentation for scripts beside the document.
import { StreamLanguage, indentUnit, type StreamParser } from "@codemirror/language";
import { julia } from "@codemirror/legacy-modes/mode/julia";
import { octave } from "@codemirror/legacy-modes/mode/octave";
import { python } from "@codemirror/legacy-modes/mode/python";
import { r } from "@codemirror/legacy-modes/mode/r";
import type { Extension } from "@codemirror/state";
import { languageOf, type Language } from "../scripts";

const PARSERS: Record<Language, StreamParser<unknown>> = { python, r, julia, octave };
/** As each language's own style has it. */
const INDENT: Record<Language, number> = { python: 4, r: 2, julia: 4, octave: 2 };

const made = new Map<Language, Extension>();

/** Nothing for a file that isn't a script. */
export function scriptLanguage(path: string): Extension {
  const language = languageOf(path);
  if (!language) return [];
  if (!made.has(language)) made.set(language, [StreamLanguage.define(PARSERS[language]), indentUnit.of(" ".repeat(INDENT[language]))]);
  return made.get(language)!;
}
