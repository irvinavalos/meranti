import { expect, it } from "vitest";
import { entriesIn } from "../bibtex";
import { escapeCell, rowsIn, tableOf } from "./pasted";

it("sees the tables of office programs and of Markdown", () => {
  expect(rowsIn("Name\tAge\nAda\t36\nAlan\t41\n")).toEqual([["Name", "Age"], ["Ada", "36"], ["Alan", "41"]]);
  expect(rowsIn('a\t"b\t""c"""\r\n1\t2\r\n')).toEqual([["a", 'b\t"c"'], ["1", "2"]]);
  expect(rowsIn("| a | b |\n|---|:-:|\n| 1 |  |")).toEqual([["a", "b"], ["1", ""]]);
});

it("leaves other text alone, unless the user says it is one", () => {
  expect(rowsIn("\tif x:\n\t\ty = 1\n")).toBeNull();
  expect(rowsIn("\tx = 1\n\ty = 1\n")).toBeNull();
  expect(rowsIn("one\ttwo")).toBeNull();
  expect(rowsIn("So, it is.\nWell, yes.")).toBeNull();
  expect(rowsIn("a,b\n1,\"2,5\"", true)).toEqual([["a", "b"], ["1", "2,5"]]);
  expect(rowsIn("a;b\n1;2,5", true)).toEqual([["a", "b"], ["1", "2,5"]]);
  expect(rowsIn(Array(200).fill("1\t2").join("\n"))).toBeNull();
});

it("escapes what LaTeX would trip over, but not LaTeX", () => {
  expect(escapeCell("R&D 5% a_b #1 {x}")).toBe("R\\&D 5\\% a\\_b \\#1 \\{x\\}");
  expect(escapeCell("$5 to $7")).toBe("\\$5 to \\$7");
  expect(escapeCell("$x_1$")).toBe("$x_1$");
  expect(escapeCell("\\alpha")).toBe("\\alpha");
  expect(escapeCell("C:\\~")).toBe("C:\\textbackslash{}\\textasciitilde{}");
  expect(escapeCell("−3")).toBe("$-$3");
});

it("writes a table, or only what is missing of one", () => {
  const rows = [["Name", "Age"], ["Ada", "36"]];
  expect(tableOf(rows, "text\n")).toBe(
    "\\begin{table}[htbp]\n\t\\centering\n\t\\caption{${1}}\n\t\\label{tab:${2}}\n\t\\begin{tabular}{lr}\n\t\t\\toprule\n\t\tName & Age \\\\\n\t\t\\midrule\n\t\tAda & 36 \\\\\n\t\t\\bottomrule\n\t\\end{tabular}\n\\end{table}\n${0}",
  );
  expect(tableOf([["1", "2"], ["3", "x"]], "\\begin{table}\n")).toBe("\\begin{tabular}{rl}\n\t\\toprule\n\t1 & 2 \\\\\n\t3 & x \\\\\n\t\\bottomrule\n\\end{tabular}");
  expect(tableOf(rows, "\\begin{table}\\begin{tabular}{ll}\n")).toBe("Name & Age \\\\\nAda & 36 \\\\");
});

it("sees BibTeX entries, if there is nothing else", () => {
  const two = '@article{a1,\n  title = {On {TeX} \\} x},\n}\n\n@Book{b2, author = "A {"} B"}\n';
  expect(entriesIn(two)?.map((e) => e.key)).toEqual(["a1", "b2"]);
  expect(entriesIn(two)?.[1].text).toBe('@Book{b2, author = "A {"} B"}');
  for (const other of ["see @article{a, title={x}}", "@article{a, title={x}", "@a.b", "\\cite{x}", "", "@string{x = {y}}"]) expect(entriesIn(other)).toBeNull();
});
