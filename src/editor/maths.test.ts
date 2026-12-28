import { expect, it } from "vitest";
import { formulaAt, macrosIn } from "./maths";

const at = (text: string) => {
  const pos = text.indexOf("|");
  return formulaAt(text.replace("|", ""), pos);
};

it("finds the formula the cursor is in", () => {
  expect(at("a $x$ and $y|^2$ b")).toEqual({ from: 10, to: 15, tex: "y^2", display: false });
  expect(at("a $x$ an|d $y$")).toBeNull();
  expect(at("costs \\$5 $a \\$|$")?.tex).toBe("a \\$");
  expect(at("% it's $5\n$$q|$$")).toMatchObject({ tex: "q", display: true });
  expect(at("$unfinished\n\n$a|$")?.tex).toBe("a");
  expect(at("\\\\[2pt] \\[ x| \\]")?.tex).toBe(" x ");
  expect(at("$|$")).toBeNull();
});

it("gives KaTeX what it knows", () => {
  expect(at("\\begin{align*}a &= b| \\label{x}\\\\ c &= d \\nonumber\\\\\n\\end{align*}")?.tex).toBe("\\begin{aligned}a &= b \\\\ c &= d \\end{aligned}");
  expect(at("\\begin{equation}\\begin{split}a|\\end{split}\\end{equation}")?.tex).toBe("\\begin{aligned}a\\end{aligned}");
});

it("reads the commands of a document", () => {
  const text = "\\newcommand{\\R}{\\mathbb{R}}\n\\renewcommand\\v[1]{\\mathbf{#1}} % \\newcommand{\\no}{x}\n\\DeclareMathOperator*{\\argmin}{arg\\,min}\\def\\eps{\\varepsilon}\\newcommand{\\o}[2][x]{#1}\\newcommand{\\E}{\\ensuremath{E}\\xspace}";
  expect(macrosIn(text)).toEqual({ "\\R": "\\mathbb{R}", "\\v": "\\mathbf{#1}", "\\argmin": "\\operatorname*{arg\\,min}", "\\eps": "\\varepsilon", "\\E": "{E}" });
});
