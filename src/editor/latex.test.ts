import { highlightTree, tagHighlighter } from "@lezer/highlight";
import { expect, it } from "vitest";
import { latex, latexTags } from "./latex";

const names = tagHighlighter(Object.entries(latexTags).map(([name, tag]) => ({ tag, class: name })));

/** The parts of a text that have a colour of their own, joined where they touch. */
function parts(text: string): string[] {
  const found: string[] = [];
  let end = -1;
  highlightTree(latex.parser.parse(text), names, (from, to, kind) => {
    const last = found.at(-1);
    if (from === end && last?.startsWith(kind + " ")) found[found.length - 1] = last + text.slice(from, to);
    else found.push(`${kind} ${text.slice(from, to)}`);
    end = to;
  });
  return found;
}

it("tells headings from their text", () => {
  expect(parts("\\section*{Results} after")).toEqual(["structure \\section", "heading Results"]);
  expect(parts("\\section[Short]{Long} after")).toEqual(["structure \\section", "heading Short", "heading Long"]);
});

it("goes on with a heading after a command inside it", () => {
  expect(parts("\\section{A \\emph{b} c}\nd")).toEqual(["structure \\section", "heading A", "heading b", "heading c"]);
});

it("marks references and paths, but not their options or what follows", () => {
  expect(parts("\\cite[p. 3]{knuth} x \\input{ch/one}").filter((p) => !/ (p|\.|3)/.test(p))).toEqual(["reference knuth", "reference ch/one"]);
  expect(parts("\\textbf{bold} plain")).toEqual([]);
});

it("sees environments that are maths until they end", () => {
  expect(parts("\\begin{align}\n x\n\\end{align}\ny")).toEqual([
    "structure \\begin", "environment align", "maths x", "structure \\end", "environment align",
  ]);
  expect(parts("\\begin{align}\nf(x) y 1\n\\end{align}").filter((p) => p.startsWith("maths"))).toEqual(["maths f", "maths x", "maths y", "maths 1"]);
  expect(parts("\\begin{itemize}\n x\n\\end{itemize}")).not.toContain("maths x");
});
