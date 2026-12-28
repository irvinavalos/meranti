import { expect, it } from "vitest";
import { needsEnd, rank, wantsCompletion } from "./complete";

it("suggests while typing commands and arguments only", () => {
  for (const yes of ["\\se", "a \\cite{", "\\cite[p.~3]{knu", "\\\\\\al", "\\begin{ite"]) {
    expect(wantsCompletion(yes, false), yes).toBe(true);
  }
  for (const no of ["", "word", "\\", "\\\\", "\\\\next", "\\textbf{a} b", "@bo"]) {
    expect(wantsCompletion(no, false), no).toBe(false);
  }
  expect(wantsCompletion("@bo", true)).toBe(true);
});

it("puts everyday commands first, once each", () => {
  const found = ["sec", "secdef", "section"].map((label) => ({ label, detail: null, insert: label, from: 1 }));
  expect(rank("\\sec", found).map((f) => f.label)).toEqual(["section", "sec", "secdef"]);
  expect(rank("x \\foot", [])).toEqual([{ label: "footnote", detail: null, insert: "footnote", from: 3 }]);
  expect(rank("\\ref{sec", found)).toEqual(found);
});

it("knows when an environment is still open", () => {
  expect(needsEnd("\\begin{a}\n\\begin{it\n\\end{a}")).toBe(true);
  expect(needsEnd("\\begin{it\n\\end{itemize}")).toBe(false);
});
