import { getIndentUnit } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { scriptLanguage } from "./scriptLanguage";

test("a script gets the comments and indentation of its language", () => {
  const python = EditorState.create({ doc: "x = 1", extensions: scriptLanguage("scripts/a.py") });
  expect(python.languageDataAt<{ line: string }>("commentTokens", 0)[0].line).toBe("#");
  expect(getIndentUnit(python)).toBe(4);
  expect(scriptLanguage("data.csv")).toEqual([]);
});
