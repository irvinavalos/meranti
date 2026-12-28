import { Text } from "@codemirror/state";
import { expect, test } from "vitest";
import { headingsAt, structureOf } from "./structure";

const read = (...lines: string[]) => structureOf(Text.of(lines));
const folds = (...lines: string[]) => [...read(...lines).folds].sort(([a], [b]) => a - b);

test("reads headings and which one a line is under", () => {
  const { headings } = read(
    "\\chapter{One}\\label{c}",
    "\\section[Short]{A \\emph{long} title~here}",
    "\\subsection*{Deep}",
    "text % \\section{Not this}",
    "\\section{Two \\label{x}}",
    "\\newcommand{\\s}{\\section}",
  );
  expect(headings.map((h) => [h.level, h.title, h.line])).toEqual([
    [1, "One", 1], [2, "A long title here", 2], [3, "Deep", 3], [2, "Two", 5],
  ]);
  const names = (line: number) => headingsAt(headings, line).map((h) => h.title);
  expect(names(4)).toEqual(["One", "A long title here", "Deep"]);
  expect(names(6)).toEqual(["One", "Two"]);
  expect(headingsAt(headings.slice(1), 1)).toEqual([]);
});

test("folds sections up to the next one, without the blank lines between them", () => {
  expect(folds("\\section{A}", "a", "", "\\subsection{B}", "b", "", "\\section{C}")).toEqual([[1, 5], [4, 5]]);
});

test("folds environments but leaves their end visible, also with sections inside", () => {
  expect(folds("\\begin{document}", "\\section{A}", "a", "\\end{document}")).toEqual([[1, 3], [2, 3]]);
  expect(folds("\\begin{a}", "\\begin{a}", "x", "\\end{a}", "\\end{a}")).toEqual([[1, 4], [2, 3]]);
  expect(folds("\\begin{a}\\end{a}", "\\begin{b}", "\\end{b}")).toEqual([]);
});

test("copes with unfinished and literal text", () => {
  expect(folds("\\begin{a}", "\\begin{b}", "x", "\\end{a}", "\\end{c}")).toEqual([[1, 3]]);
  const code = read("\\begin{verbatim}", "\\section{Code} % \\end{verbatim}", "\\section{Real}", "x");
  expect(code.headings.map((h) => h.title)).toEqual(["Real"]);
});
