import { describe, expect, it } from "vitest";
import { wordDiff } from "./words";

const words = (a: string, b: string) =>
  wordDiff(a, b).map((c) => [a.slice(c.fromA, c.toA), b.slice(c.fromB, c.toB)]);

describe("wordDiff", () => {
  it("marks whole words", () => {
    expect(words("a small mistaek here", "a small mistake here")).toEqual([["mistaek", "mistake"]]);
    expect(words("les élèves", "les élève")).toEqual([["élèves", "élève"]]);
    expect(words("one two three", "one 2 three")).toEqual([["two", "2"]]);
  });

  it("leaves words beside added or removed text alone", () => {
    expect(words("the dog, and", "the dog and")).toEqual([[",", ""]]);
    expect(words("one three", "one two three")).toHaveLength(1);
    expect(words("same", "same")).toEqual([]);
  });

  it("always turns the first text into the second", () => {
    const texts = ["", "abc", "a b\nc d\n", "xaybzc", "abc abd", "b abc\n\nabd x", "aXbXc d", "axbxc dd"];
    for (const a of texts)
      for (const b of texts) {
        let [at, text] = [0, ""];
        for (const c of wordDiff(a, b)) {
          text += a.slice(at, c.fromA) + b.slice(c.fromB, c.toB);
          at = c.toA;
        }
        expect(text + a.slice(at)).toBe(b);
      }
  });
});
