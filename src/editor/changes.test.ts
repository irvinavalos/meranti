import { expect, test } from "vitest";
import { changedLines } from "./changes";

test("marks added, changed and removed lines", () => {
  const before = ["a", "b", "c", "d"];
  expect(changedLines(before, before)).toEqual([]);
  expect(changedLines(before, ["a", "new", "b", "c", "d"])).toEqual([[2, "added"]]);
  expect(changedLines(before, ["a", "B", "c", "d"])).toEqual([[2, "changed"]]);
  expect(changedLines(before, ["a", "c", "d"])).toEqual([[2, "removed"]]);
  expect(changedLines(before, ["a", "b", "c"])).toEqual([[3, "removed"]]);
  expect(changedLines(before, ["A", "b", "d", "e"])).toEqual([[1, "changed"], [3, "removed"], [4, "added"]]);
});
