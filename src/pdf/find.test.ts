import { expect, it } from "vitest";
import { findOn, readPage, type Piece } from "./find";

const piece = (str: string, ends = false, y = 0): Piece => ({ str, x: 10, y, width: str.length * 5, height: 10, ends });

it("finds words whatever their case, accents and ligatures", () => {
  const page = readPage([piece("Gödel’s ﬁrst Theorem")]);
  expect(findOn(page, "godel")).toEqual([[{ x: 10, y: 0, width: 25, height: 10 }]]);
  expect(findOn(page, "first theorem")).toHaveLength(1);
  expect(findOn(page, "  ")).toEqual([]);
});

it("finds text that goes on in the next line, also a divided word", () => {
  const page = readPage([piece("we recog-", true), piece("nise the", true, 12), piece("other one", false, 24)]);
  expect(findOn(page, "recognise")).toEqual([
    [{ x: 25, y: 0, width: 25, height: 10 }, { x: 10, y: 12, width: 20, height: 10 }],
  ]);
  expect(findOn(page, "the other")[0]).toHaveLength(2);
});

it("counts every place", () => {
  expect(findOn(readPage([piece("a b a b a")]), "a")).toHaveLength(3);
});
