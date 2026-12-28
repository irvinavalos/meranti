import { Text } from "@codemirror/state";
import { expect, it } from "vitest";
import { lineOfRow, piecesOf, rowsOf } from "./minimap";

it("gives long lines several rows, and finds lines by row", () => {
  const rows = rowsOf(Text.of(["a", "x".repeat(25), "", "b"]), 10);
  expect([...rows]).toEqual([0, 1, 4, 5, 6]);
  expect([0, 1, 3, 4, 5, 99].map((r) => lineOfRow(rows, r))).toEqual([0, 1, 1, 2, 3, 3]);
});

it("works for an empty file", () => {
  const rows = rowsOf(Text.empty, 80);
  expect([...rows]).toEqual([0, 1]);
  expect(lineOfRow(rows, 0)).toBe(0);
});

it("tells commands, comments and headings apart", () => {
  const inks = (line: string) => piecesOf(line).map((p) => `${p.ink} ${line.slice(p.from, p.to)}`);
  expect(inks("a \\emph{b} 5\\% % c d")).toEqual(["plain a", "command \\emph", "plain {b}", "plain 5", "plain \\%", "comment % c d"]);
  expect(inks("\\section{One two}").every((p) => p.startsWith("heading"))).toBe(true);
});
