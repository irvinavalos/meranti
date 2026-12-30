import { expect, it } from "vitest";
import { changeOf, changesFor, renamedIn } from "./moves";
import { cleanPath } from "./paths";

const there = new Set(["main.tex", "refs.bib", "own.sty", "chapters/one.tex", "chapters/two.tex", "figs/a.png", "figs/b.pdf", "data/x.csv", "code/run.py", "other/paper.tex"]);
/** The text after the move of `from` to `to`. */
const after = (text: string, from: string, to: string, path = "main.tex", mains = ["main.tex"]) =>
  changeOf(path, text, renamedIn(text, path, mains, there, { from, to })).new;

it("changes what names a file, and leaves out the same ending", () => {
  expect(after("\\input{chapters/one} \\include{ chapters/one.tex }\\includeonly{chapters/one,chapters/two}", "chapters/one.tex", "chapters/intro.tex")).toBe(
    "\\input{chapters/intro} \\include{ chapters/intro.tex }\\includeonly{chapters/intro,chapters/two}",
  );
  expect(after("\\includegraphics[width=1cm]{figs/a}\\includegraphics*{./figs/a.png}", "figs/a.png", "a2.png")).toBe("\\includegraphics[width=1cm]{a2}\\includegraphics*{./a2.png}");
  expect(after("\\bibliography{refs}\\addbibresource{refs.bib}\\usepackage{own,amsmath}", "refs.bib", "bib/all.bib")).toBe("\\bibliography{bib/all}\\addbibresource{bib/all.bib}\\usepackage{own,amsmath}");
  expect(after("\\usepackage{own,amsmath}", "own.sty", "tex/mine.sty")).toBe("\\usepackage{tex/mine,amsmath}");
  expect(after("\\inputminted{python}{code/run.py}\\addplot table[x=a, col sep=comma] {data/x.csv};", "code", "src")).toBe("\\inputminted{python}{src/run.py}\\addplot table[x=a, col sep=comma] {data/x.csv};");
  expect(after("\\addplot table[x=a] {data/x.csv};\\pgfplotstabletypeset[\n\tcol sep=comma,\n]{data/x.csv}", "data/x.csv", "x.csv")).toBe("\\addplot table[x=a] {x.csv};\\pgfplotstabletypeset[\n\tcol sep=comma,\n]{x.csv}");
});

it("follows a folder, and names from the main file's folder", () => {
  expect(after("\\input{chapters/two}", "chapters", "parts/all", "chapters/one.tex")).toBe("\\input{parts/all/two}");
  // Its own folder moved, but names in it start from the main file.
  expect(after("\\includegraphics{figs/b}", "chapters/one.tex", "x/one.tex", "chapters/one.tex")).toBe("\\includegraphics{figs/b}");
});

it("changes the names in a main file that moves itself", () => {
  expect(after("\\input{chapters/one}\\includegraphics{figs/a}", "main.tex", "thesis/main.tex")).toBe("\\input{../chapters/one}\\includegraphics{../figs/a}");
  // Another document, whose files don't start from this one.
  expect(after("\\input{../chapters/one}", "chapters", "other/ch", "other/paper.tex", ["other/paper.tex"])).toBe("\\input{ch/one}");
});

it("knows folders for pictures, and the main file of a subfile", () => {
  expect(after("\\graphicspath{{figs/}{./img/}}\\includegraphics{a}", "figs", "pictures")).toBe("\\graphicspath{{pictures/}{./img/}}\\includegraphics{a}");
  expect(after("\\graphicspath{{figs/}}\\includegraphics{a}", "figs/a.png", "figs/c.png")).toBe("\\graphicspath{{figs/}}\\includegraphics{c}");
  expect(after("\\graphicspath{{figs/}}\\includegraphics{a}", "figs/a.png", "a.png")).toBe("\\graphicspath{{figs/}}\\includegraphics{a}");
  expect(after("\\documentclass[../main]{subfiles}", "main.tex", "thesis.tex", "chapters/one.tex")).toBe("\\documentclass[../thesis]{subfiles}");
});

it("leaves alone what it doesn't know", () => {
  const text = "\\input{chapters/three}\\input{\\dir/one}\\includegraphics{#1}\\input{../../etc}\\newcommand{\\input}{}\\usepackage[a]{amsmath} chapters/one";
  expect(after(text, "chapters", "x")).toBe(text);
});

it("counts a line break as one", () => {
  const text = "a\r\nb\r\n\\input{chapters/one}\r\n";
  const change = changeOf("main.tex", text, renamedIn(text, "main.tex", ["main.tex"], there, { from: "chapters", to: "x" }));
  expect(change.edits).toEqual([{ from: 11, to: 23, insert: "x/one" }]);
  expect(change.new).toBe("a\r\nb\r\n\\input{x/one}\r\n");
});

it("goes through the files of each document", () => {
  const texts = new Map([
    ["main.tex", "\\graphicspath{{figs/}}\\input{chapters/one}"],
    ["chapters/one.tex", "\\includegraphics{a}"],
    ["other/paper.tex", "\\input{../chapters/one}"],
  ]);
  const documents = [{ path: "main.tex", parts: ["chapters/one.tex"] }, { path: "other/paper.tex", parts: ["chapters/one.tex"] }];
  const found = (from: string, to: string) => changesFor({ from, to }, texts, documents, there).map((c) => `${c.path}: ${c.new}`);
  expect(found("figs/a.png", "figs/c.png")).toEqual(["chapters/one.tex: \\includegraphics{c}"]);
  expect(found("chapters/one.tex", "one.tex")).toEqual(["main.tex: \\graphicspath{{figs/}}\\input{one}", "other/paper.tex: \\input{../one}"]);
  expect(found("chapters/two.tex", "two.tex")).toEqual([]);
});

it("cleans paths, and finds those that lead out", () => {
  expect(["a/../b.tex", "./a//b", "a/.."].map(cleanPath)).toEqual(["b.tex", "a/b", ""]);
  expect(cleanPath("a/../../b")).toBeNull();
});
