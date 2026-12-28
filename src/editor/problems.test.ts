import { Text } from "@codemirror/state";
import { expect, it } from "vitest";
import type { Diagnostic } from "../api";
import { marksFor } from "./problems";

const doc = Text.of(["\\a", "  \\bad x", ""]);
const at = (line: number | null, rest: Partial<Diagnostic> = {}): Diagnostic => ({
  severity: "error",
  file: "main.tex",
  message: "Undefined",
  line,
  ...rest,
});

it("marks the text of the line, without its indentation", () => {
  expect(marksFor(doc, "main.tex", [at(2)])).toEqual([
    { from: 5, to: 11, severity: "error", message: "Undefined" },
  ]);
});

it("leaves out other files, remarks and problems without a line", () => {
  const rest = [at(1, { file: "b.tex" }), at(1, { severity: "info" }), at(null), at(1, { file: null })];
  expect(marksFor(doc, "main.tex", rest)).toEqual([]);
});

it("keeps lines past the end inside the document", () => {
  expect(marksFor(doc, "main.tex", [at(99)])[0]).toMatchObject({ from: 12, to: 12 });
});
