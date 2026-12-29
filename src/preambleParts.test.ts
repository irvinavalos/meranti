import { expect, it } from "vitest";
import { readPreamble } from "./preamble";
import { BUILT_IN, clashesOf, isParts, newId, partOf, pathOf, placesFor, usedIn, withoutPart, type Part } from "./preambleParts";

const part = (id: string) => BUILT_IN.find((p) => p.id === id)!;
const put = (text: string, edits: readonly { from: number; to: number; insert: string }[]) => [...edits].reverse().reduce((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text);
const add = (main: string, parts: readonly Part[], used: readonly Part[] = []) => put(main, placesFor(main, parts, used)!.map(({ at, insert }) => ({ from: at, to: at, insert })));
const EMPTY = "\\documentclass{article}\n\\begin{document}\n";
const there = (text: string) => readPreamble("main.tex", new Set(), async () => text);

it("puts the built-in parts in an order that works, however they are added", () => {
  expect(isParts(BUILT_IN)).toBe(true);
  const order = ["page", "maths", "figures", "drawings", "links", "theorems", "homework", "colours", "algebra", "combinatorics", "probability"];
  expect(usedIn(add(EMPTY, BUILT_IN))).toEqual(order);
  let main = EMPTY;
  const used: Part[] = [];
  for (const id of ["links", "theorems", "page", "colours", "maths"]) {
    main = add(main, [part(id)], used);
    used.push(part(id));
  }
  // cleveref has to find amsthm, which only the theorems loaded at first.
  expect(main).toBe("\\documentclass{article}\n\\usepackage{amsthm}\n\\input{preamble/page}\n\\input{preamble/maths}\n\\input{preamble/links}\n\\input{preamble/theorems}\n\\input{preamble/colours}\n\\begin{document}\n");
});

it("fits parts in with what the document has", () => {
  const main = "\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{hyperref}\n\\newcommand{\\x}{x}\n\\begin{document}";
  expect(add(main, [part("figures"), part("theorems")])).toBe(
    "\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{amsthm}\n\\input{preamble/figures}\n\\usepackage{hyperref}\n\\newcommand{\\x}{x}\n\\input{preamble/theorems}\n\\begin{document}",
  );
  expect(placesFor("\\section{A}", [part("maths")], [])).toBeNull();
  expect(pathOf("maths", "paper/main.tex")).toBe("paper/preamble/maths.tex");
});

it("takes a part out again", () => {
  const main = "\\documentclass{article}\n  \\input{preamble/a} % mine\n\\input{./preamble/b.tex}\n% \\input{preamble/c}\n\\begin{document}\n\\input{preamble/d}";
  expect(usedIn(main)).toEqual(["a", "b"]);
  expect(put(main, withoutPart(main, "b"))).toBe(main.replace("\\input{./preamble/b.tex}\n", ""));
  expect(put(main, withoutPart(main, "a"))).toBe(main.replace("\\input{preamble/a}", ""));
  expect(withoutPart(main, "c")).toEqual([]);
  const added = add(EMPTY, [part("maths")]);
  expect(put(added, withoutPart(added, "maths"))).toBe(EMPTY);
});

it("knows when LaTeX would stop", async () => {
  const of = async (id: string, text: string) => clashesOf(part(id), await there(text));
  expect(await of("maths", EMPTY)).toEqual([]);
  expect((await of("maths", "\\newcommand{\\R}{r}\\newcommand\\N{n}"))[0]).toMatch(/defines \\N, \\R\.$/);
  expect((await of("theorems", "\\newtheorem{lemma}{L}"))[0]).toContain("the environment lemma");
  expect(await of("algebra", "\\DeclareMathOperator{\\Hom}{Hom}")).toEqual([]);
  expect(await of("page", "\\usepackage{geometry}")).toEqual(["The preamble already loads geometry, with other options."]);
  expect(await of("page", "\\usepackage[ margin = 1in, a4paper]{geometry}")).toEqual([]);
  expect((await of("theorems", "\\documentclass{beamer}"))[0]).toContain("beamer");
  for (const p of BUILT_IN) for (const q of BUILT_IN) if (p !== q) expect(await clashesOf(p, await there(q.text)), `${p.id} ${q.id}`).toEqual([]);
});

it("makes a part of a document, of definitions or of a simple package", () => {
  const paper = "% me\r\n\\documentclass[11pt]{article}\r\n\\usepackage{amsmath}\r\n\\title{On {\\bf all} \\} of it\\\\ now} % x\r\n\\author{Me}\r\n\\date{}\r\n\\newcommand{\\R}{r}\r\n\\begin{document}\r\nText";
  expect(partOf("a.tex", paper)).toBe("\\usepackage{amsmath}\n\\newcommand{\\R}{r}\n");
  expect(partOf("defs.tex", "\\newcommand{\\R}{r}\n")).toBe("\\newcommand{\\R}{r}\n");
  expect(partOf("my.sty", "\\NeedsTeXFormat{LaTeX2e}\n\\ProvidesPackage{my}[2020/01/01 x]\n\\def\\my@x{1}\n\\endinput\nrest")).toBe("\\makeatletter\n\\def\\my@x{1}\n\\makeatother\n");
  expect(() => partOf("my.sty", "\\DeclareOption{a}{}")).toThrow("as it is");
  expect(() => partOf("a.tex", "\\documentclass{article}\n% no\n\\begin{document}")).toThrow("nothing");
});

it("names files so that they fit everywhere", () => {
  expect(newId("Übung & Macros!", [])).toBe("ubung-macros");
  expect(newId("Maths", [{ id: "maths-2" }])).toBe("maths-3");
  expect(newId("…", [])).toBe("part");
});
