import { expect, it } from "vitest";
import { whereAt } from "./where";

/** What it is at the |. */
const at = (text: string) => whereAt(text.replace("|", ""), text.indexOf("|"));

it("knows maths, finished or not", () => {
  for (const text of ["$|", "a $x|$ b", "$$x|", "\\(x|", "\\[ x|\n\\]", "\\begin{align*}\n a &= |\n\\end{align*}", "$a$ and $b|", "$a$$b|$", "$\\frac{a|}{b}$", "\\ensuremath{x|}", "\\begin{tikzcd} A|", "\\newcommand{\\N}{|", "$\\text{if } x|$", "$\\begin{cases} x|"])
    expect([text, at(text)]).toEqual([text, "maths"]);
});

it("knows prose, also inside maths", () => {
  for (const text of ["|", "$x$ |", "\\$5 |", "$x\n\n|", "$\\text{if |}$", "\\begin{equation}x\\end{equation} |", "\\(x\\) |", "$$x$$ |", "\\begin{proof} a|", "\\newcommand{\\N}{x}\n|", "% $\n|", "\\emph{a|", "$a$$b$ |"])
    expect([text, at(text)]).toEqual([text, "prose"]);
});

it("keeps out of names, comments and listings", () => {
  for (const text of ["\\label{eq:|}", "\\begin{equation}\\label{eq:|}", "see \\eqref{|", "\\cite[p.~2]{|", "\\begin{ali|", "a % b|", "\\begin{verbatim}\n\n$x|", "\\includegraphics[width=2cm]{|"])
    expect([text, at(text)]).toEqual([text, "other"]);
});
