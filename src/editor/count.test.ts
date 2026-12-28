import { expect, it } from "vitest";
import { countDocument, countWords, includes } from "./count";

it("counts what is read, however it is written", () => {
  expect(countWords("Erd\\H{o}s and G\\\"odel, na{\\\"i}ve \\c{c}a Stra{\\ss}e hy\\-phen.")).toBe(7);
  expect(countWords("\\section{A title} In $x + y$ we \\textbf{see} it~\\cite{abc}. % not this")).toBe(6);
  expect(countWords("\\documentclass{a}\\title{x}\n\\begin{document}One two.\\end{document} three")).toBe(3);
});

it("finds the files a document is made of", async () => {
  expect(includes("\\input{a} % \\input{b}\n\\import{x/}{y}", "p/q/m.tex", "p/")).toEqual([["p/a.tex", "p/q/a.tex"], ["p/x/y.tex", "p/q/x/y.tex"]]);
  const files: Record<string, string> = { "m.tex": "one \\include{c/a} \\input{gone}", "c/a.tex": "two three \\input{c/b.tex} \\input{m}", "c/b.tex": "four", "z.tex": "no" };
  expect(await countDocument("m.tex", new Set(Object.keys(files)), async (p) => files[p])).toEqual([
    { path: "m.tex", words: 1 },
    { path: "c/a.tex", words: 2 },
    { path: "c/b.tex", words: 1 },
  ]);
});
