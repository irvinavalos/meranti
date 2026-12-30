import { expect, it } from "vitest";
import { isOrdinary, proseWords } from "./prose";

const words = (text: string) => proseWords(text).map((w) => w.text).join(" ");

it("reads prose, also inside commands", () => {
  expect(words("Some \\emph{strong} words, don't you-know.")).toBe("Some strong words don't you-know");
  expect(words("\\section[Short]{A long title} \\item[One] two")).toBe("Short A long title One two");
  expect(words("\\begin{quote}Said so\\end{quote}")).toBe("Said so");
});

it("gives the places of words", () => {
  const text = "a \\textbf{bold}";
  expect(proseWords(text).map((w) => text.slice(w.from, w.to))).toEqual(["a", "bold"]);
});

it("skips labels, keys, files and other arguments that aren't prose", () => {
  expect(words("See~\\cref{sec:intro} and \\citep[see][p.~3]{knuth84} \\label{foo} end")).toBe("See and end");
  expect(words("\\includegraphics[width=3cm]{figs/plot} \\input{ch/one} \\vspace{2em} x")).toBe("x");
  expect(words("\\href{https://foo.org}{the site} \\textcolor{red}{warm} \\multicolumn{2}{c}{both}")).toBe("the site warm both");
  expect(words("\\newcommand{\\foo}[1]{abc #1} \\def\\bar#1{def} after")).toBe("after");
  expect(words("\\begin{tabular}{lcr} cell \\end{tabular} \\begin{figure}[htbp] fig \\end{figure}")).toBe("cell fig");
});

it("skips maths, and code, and comments", () => {
  expect(words("If $x$ and \\(y\\) then $$abc$$ or \\[ def \\] so")).toBe("If and then or so");
  expect(words("a \\begin{align*} foo \\text{bar} \\end{align*} b")).toBe("a b");
  expect(words("a \\begin{lstlisting}\nint foo;\n\\end{lstlisting} b \\verb|teh x| c \\lstinline{teh} d")).toBe("a b c d");
  expect(words("yes % teh comment\nand 100\\% sure")).toBe("yes and 100 sure");
});

it("recovers from a formula that isn't closed", () => {
  expect(words("costs $5 only\n\nNext paragraph")).toBe("costs Next paragraph");
});

it("recovers from a brace that isn't closed", () => {
  expect(words("\\cite{knuth and\nnext line")).toBe("next line");
});

it("leaves out words with commands inside them", () => {
  expect(words("caf\\'e na\\\"{\\i}ve hy\\-phen \\textit{un}likely the $n$th G\\\"odel ok")).toBe("the ok");
});

it("leaves out addresses", () => {
  expect(words("at https://foo.org/bar?x and me@site.org now")).toBe("at and now");
});

it("reads only the title in the preamble", () => {
  expect(words("\\documentclass{article}\n\\title{My Paper}\n\\foo{bar}\n\\begin{document}\nText\n\\end{document} after")).toBe("My Paper Text");
});

it("knows other alphabets and curly apostrophes", () => {
  expect(words("l’équation Straße теорема")).toBe("l’équation Straße теорема");
});

it("doesn't judge acronyms, names of programs and numbers", () => {
  expect(["the", "Knuth", "NASA", "arXiv", "PhD", "x", "10th"].filter(isOrdinary)).toEqual(["the", "Knuth"]);
});

it("takes the name of a file for no word", () => {
  expect(words("Run scripts/count.py, then see data.csv. The end.py")).toBe("Run then see The");
  expect(words("It is so.textual and a.b")).toBe("It is so textual and a b");
});

it("is quick on a long document", () => {
  const text = "\\section{One} Some words $x^2$ and \\cite{key} more \\emph{text}. % note\n".repeat(20_000);
  const start = performance.now();
  expect(proseWords(text)).toHaveLength(120_000);
  expect(performance.now() - start).toBeLessThan(1500);
});
