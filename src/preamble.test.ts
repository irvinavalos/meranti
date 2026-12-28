import { expect, it } from "vitest";
import { insertions, missing, needsOf, packageNeed, readPreamble } from "./preamble";
import { BUILT_IN } from "./snippetSets";

const names = (text: string) => needsOf(text).map((n) => n.name);
const preambleOf = (files: Record<string, string>) => readPreamble("main.tex", new Set(Object.keys(files)), async (p) => files[p]);
const add = async (needs: string[], text: string, environments: string[] = []) => {
  const all = [...needs.map(packageNeed), ...environments.flatMap((e) => needsOf(`\\begin{${e}}`).filter((n) => n.kind === "environment"))];
  const places = insertions(text, all);
  return places && [...places].reverse().reduce((t, { at, insert }) => t.slice(0, at) + insert + t.slice(at), text);
};

it("knows what a snippet needs", () => {
  expect(names("\\frac{1}{2} \\in x \\textbf{a}")).toEqual([]);
  expect(names("\\mathbb{R} \\text{if}")).toEqual(["amsmath", "amssymb"]);
  expect(names("\\begin{solution}")).toEqual(["amsthm", "solution"]);
  const cd = BUILT_IN.flatMap((s) => s.snippets).find((s) => s.name === "cd")!;
  expect(names(cd.text)).toEqual(["tikz-cd"]);
});

it("finds what is loaded, also by files of the project, but not in comments", async () => {
  const found = await preambleOf({
    "main.tex": "\\documentclass[11pt]{article}\n\\usepackage[a,\n b]{amsmath, own}\n% \\usepackage{tikz}\n\\input{pre}\n\\begin{document}\\usepackage{late}",
    "own.sty": "\\RequirePackage{amssymb}\n\\newtheorem*{claim}{Claim}",
    "pre.tex": "\\newtheorem{Theorem}{Theorem}\n\\declaretheorem[numberwithin=section]{lemma,remark}",
  });
  expect([...found.packages]).toEqual(["class:article", "amsmath", "own", "amssymb"]);
  expect([...found.environments]).toEqual(["claim", "Theorem", "lemma", "remark"]);
  expect(missing(needsOf("\\mathbb \\begin{theorem} \\begin{lemma} \\begin{tikzcd}"), found).add.map((n) => n.name)).toEqual(["tikz-cd"]);
});

it("adds nothing that would collide, and says why", async () => {
  const of = async (preamble: string, text: string) => missing(needsOf(text), await preambleOf({ "main.tex": preamble }));
  const fig = await of("\\documentclass{article}\\usepackage{subfig}", "\\begin{subfigure}");
  expect(fig.add).toEqual([]);
  expect(fig.problems[0]).toContain("subfig");
  expect((await of("\\documentclass{article}\\usepackage{unicode-math}", "\\mathbb{R}")).add).toEqual([]);
  expect(await of("\\documentclass{beamer}", "\\begin{theorem} \\begin{proof} \\text{a}")).toEqual({ add: [], problems: [] });
  const springer = await of("\\documentclass{llncs}", "\\begin{theorem} \\begin{proof}");
  expect([springer.add, springer.problems.length]).toEqual([[], 2]);
});

it("puts packages after the others, but before those that come last", async () => {
  expect(await add(["tikz"], "\\documentclass{article}\n\\usepackage{a}\n\\usepackage[x]{hyperref}\n\\begin{document}")).toBe(
    "\\documentclass{article}\n\\usepackage{a}\n\\usepackage{tikz}\n\\usepackage[x]{hyperref}\n\\begin{document}",
  );
  expect(await add(["cleveref", "tikz"], "\\documentclass{article}\n\\usepackage{hyperref}\n\\usepackage{b}\n\\begin{document}", ["lemma"])).toBe(
    "\\documentclass{article}\n\\usepackage{tikz}\n\\usepackage{hyperref}\n\\usepackage{b}\n\\usepackage{cleveref}\n\\newtheorem{lemma}{Lemma}\n\\begin{document}",
  );
});

it("stays out of conditions and comments, and needs a preamble", async () => {
  expect(await add(["tikz"], "\\documentclass{article} % x\n\\newif\\ifdraft\n\\ifdraft\n\\usepackage{a}\n\\fi\n\\begin{document}")).toBe(
    "\\documentclass{article} % x\n\\usepackage{tikz}\n\\newif\\ifdraft\n\\ifdraft\n\\usepackage{a}\n\\fi\n\\begin{document}",
  );
  expect(await add(["tikz"], "\\documentclass{article}\\begin{document}")).toBe("\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}");
  const both = insertions("\\documentclass{article}\n\\begin{document}", [...needsOf("\\begin{lemma}"), packageNeed("amsthm")]);
  expect(both?.map((p) => p.insert)).toEqual(["\\usepackage{amsthm}\n\\newtheorem{lemma}{Lemma}\n"]);
  expect(await add(["tikz"], "% \\begin{document}\n\\section{A}")).toBeNull();
});
