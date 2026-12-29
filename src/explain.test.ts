import { expect, it } from "vitest";
import { explain } from "./explain";

it("names the package of a command or environment it knows", () => {
  expect(explain("Undefined control sequence \\mathbb")).toBe("The preamble needs \\usepackage{amssymb} for \\mathbb.");
  expect(explain("Undefined control sequence \\qty")).toContain("siunitx");
  expect(explain("Undefined control sequence \\lamda")).toContain("spelling");
  expect(explain("LaTeX Error: Environment tikzcd undefined.")).toContain("\\usepackage{tikz-cd}");
  expect(explain("LaTeX Error: Environment lemma undefined.")).toContain("\\newtheorem{lemma}{Lemma}");
  expect(explain("LaTeX Error: Environment solution undefined.")).toContain("\\newenvironment{solution}");
  expect(explain("LaTeX Error: Environment lema undefined.")).toContain("spelling of lema");
});

it("explains common errors, and is silent about the rest", () => {
  expect(explain("LaTeX Error: \\begin{itemize} on input line 3 ended by \\end{document}.")).toContain("An \\end{itemize} is missing");
  expect(explain("LaTeX Error: \\begin{document} ended by \\end{solution}.")).toContain("no \\begin{solution}");
  expect(explain("File ended while scanning use of \\frac .")).toContain("}");
  expect(explain("LaTeX Error: \\mathbb allowed only in math mode.")).toContain("\\mathbb only works in a formula");
  expect(explain("Missing $ inserted")).toContain("formula");
  expect(explain("Undefined control sequence")).toBeNull();
  expect(explain("Emergency stop")).toBeNull();
  expect(explain("Package pgfplots Error: Could not read table file 'data/a.csv' in 'search path=.'")).toContain("no data/a.csv");
  expect(explain("LaTeX Error: File `cat.png' not found.")).toContain("no cat.png");
  expect(explain("LaTeX Error: File `nope.sty' not found.")).toBeNull();
});
