import { closeBrackets, insertBracket } from "@codemirror/autocomplete";
import { EditorState, type Extension } from "@codemirror/state";
import { expect, it } from "vitest";
import { latex } from "./latex";
import { scriptLanguage } from "./scriptLanguage";

/** What is there after typing `text` one key at a time. */
function typed(text: string, language: Extension = latex) {
  let state = EditorState.create({ extensions: [closeBrackets(), language] });
  for (const key of text) state = (insertBracket(state, key) ?? state.update(state.replaceSelection(key))).state;
  return state.doc.toString();
}

it("leaves quotes and primes in LaTeX alone", () => {
  for (const text of ["``word''", "$f''$", "(G/N)'", "it's", 'say "x"']) expect(typed(text)).toBe(text);
});

it("still closes brackets, and quotes in scripts", () => {
  expect(typed("\\frac{a")).toBe("\\frac{a}");
  expect(typed("f(x)")).toBe("f(x)");
  expect(typed("print('a", scriptLanguage("a.py"))).toBe("print('a')");
});
