import { describe, expect, it } from "vitest";
import { fileDiff, wordDiff } from "./words";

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
    const texts = [
      "", "\n", "abc", "a b\nc d\n", "xaybzc", "abc abd", "b abc\n\nabd x", "aXbXc d", "axbxc dd",
      "x", "x\ny", "x\ny\n", "\nx", "x\n\n\ny", "a b\n\nc d\n\ne f", "a b\n\nnew\n\nc d\n\ne g\n",
    ];
    for (const compare of [wordDiff, fileDiff])
      for (const a of texts)
        for (const b of texts) {
          let [atA, atB, text] = [0, 0, ""];
          for (const c of compare(a, b)) {
            expect(b.slice(atB, c.fromB)).toBe(a.slice(atA, c.fromA));
            text += a.slice(atA, c.fromA) + b.slice(c.fromB, c.toB);
            [atA, atB] = [c.toA, c.toB];
          }
          expect(text + a.slice(atA)).toBe(b);
        }
  });
});

describe("fileDiff", () => {
  const paragraph = (i: number) => Array.from({ length: 80 }, (_, w) => `w${(i * 31 + w * 17) % 97}`).join(" ");
  const paragraphs = Array.from({ length: 200 }, (_, i) => paragraph(i));
  const pairs = (a: string, b: string) =>
    fileDiff(a, b).map((c) => [a.slice(c.fromA, c.toA), b.slice(c.fromB, c.toB)]);

  it("stays exact in a long file with an edit in every paragraph", () => {
    const edited = paragraphs.map((p, i) => p.replace(/ w\d+ /, ` edit${i} `));
    const found = pairs(paragraphs.join("\n\n"), edited.join("\n\n"));
    expect(found).toHaveLength(200);
    expect(found.every(([, now], i) => now === `edit${i}`)).toBe(true);
  });

  it("sees a new paragraph as new, next to an edited one", () => {
    const old = `${paragraphs[0]}\n\n${paragraphs[1]}\n`;
    const now = `${paragraphs[0]}\n\nSomething new.\n\n${paragraphs[1].replace("w65 ", "edited ")}\n`;
    const found = pairs(old, now);
    expect(found).toHaveLength(2);
    expect(found[0][0]).toBe("");
    expect(found[1]).toEqual(["w65", "edited"]);
  });
});
