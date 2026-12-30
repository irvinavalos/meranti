import { expect, it } from "vitest";
import { pathFrom } from "../paths";
import { insertionOf, tableSnippet } from "./insertFile";

it("finds the way from the main file's folder", () => {
  expect(pathFrom("", "a/b.png")).toBe("a/b.png");
  expect(pathFrom("a", "a/b.png")).toBe("b.png");
  expect(pathFrom("hw/two", "hw/img/b.png")).toBe("../img/b.png");
});

it("inserts pictures and other files", () => {
  expect(insertionOf("parts/one.tex", "", "", "text")).toBe("\n\\input{parts/one}\n");
  const figure = insertionOf("img/cat.png", "", "", "");
  expect(figure).toContain("{img/cat.png}");
  expect(figure).toContain("\\caption{${1}}");
  expect(figure).toContain("\\label{fig:${2:cat}}");
  expect(insertionOf("cat.png", "", "", "\\begin{figure}\n")).toBe("\\includegraphics[width=0.8\\linewidth]{cat.png}");
});

it("makes a table that is read from the file", () => {
  const table = tableSnippet("data/runs.csv", "name,t_ms,x\nfirst,1.5,-2e3\nsecond,2,\n");
  expect(table).toContain("col sep=comma,");
  expect(table).toContain("columns/name/.style={string type},");
  expect(table).toContain("columns/t_ms/.style={column name={t\\_ms}},");
  expect(table).not.toContain("columns/x/");
  expect(tableSnippet("a.tsv", "a\tb\n1\t2")).toContain("col sep=tab,");
});

it("says why a file can't be a table", () => {
  const why = (text: string) => { try { return tableSnippet("a.csv", text); } catch (e) { return (e as Error).message; } };
  expect(why("a,b\n5%,1")).toContain("contains %");
  expect(why('a,b\n"x, y",1')).toContain("quoted");
  expect(why("1,2\n3,4")).toContain("name the columns");
  expect(why("a\n" + "1\n".repeat(60))).toContain("60 rows");
  expect(why("a,a\n1,2")).toContain("without a name of its own");
  expect(why("a,b\n1,x_y")).toContain("x_y");
});
