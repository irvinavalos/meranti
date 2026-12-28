import { expect, it } from "vitest";
import { inList } from "./spelling";

it("takes listed words also at the start of a sentence, but not names in lower case", () => {
  const list = new Set(["foo", "Knuth", "don't"]);
  expect(["foo", "Foo", "Knuth", "don’t"].every((w) => inList(list, w))).toBe(true);
  expect(inList(list, "knuth")).toBe(false);
});
