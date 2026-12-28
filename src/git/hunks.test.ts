import { getChunks } from "@codemirror/merge";
import { describe, expect, it } from "vitest";
import { chunksOf } from "./chunks";
import { diffState, linesOf } from "./diffState";
import { withChange, withoutChange } from "./hunks";

const chunks = (a: string, b: string) => chunksOf(linesOf(a), linesOf(b));
const lastOf = <T,>(items: readonly T[]) => items[items.length - 1];

describe("staging one change", () => {
  it("takes that change and no other", () => {
    const old = "one\ntwo\nthree\nfour\nfive\n";
    const now = "ONE\ntwo\nthree\nnew\nfour\n";
    const [first, second, third] = chunks(old, now);
    expect(withChange(old, now, first)).toBe("ONE\ntwo\nthree\nfour\nfive\n");
    expect(withChange(old, now, second)).toBe("one\ntwo\nthree\nnew\nfour\nfive\n");
    expect(withChange(old, now, third)).toBe("one\ntwo\nthree\nfour\n");
    expect(withoutChange(old, now, second)).toBe("ONE\ntwo\nthree\nfour\n");
  });

  it("keeps neighbouring paragraphs apart, also in the view", () => {
    const [old, now] = ["one a\n\ntwo b\nnext\n", "one c\n\ntwo d\nnew\n"];
    expect(chunks(old, now)).toHaveLength(2);
    expect(getChunks(diffState("a.tex", old, now, null))?.chunks).toHaveLength(2);
    expect(withChange(old, now, chunks(old, now)[1])).toBe("one a\n\ntwo d\nnew\n");
  });

  it("reaches the other text one change at a time, to the byte", () => {
    const texts = [
      "", "\n", "a", "a\n", "a\nb", "a\nb\n", "b\na\n", "\n\na\n\nb\n\n", "a\nx\nb\ny\nc", "A\nx\nB\ny\nC\n",
      "a\r\nb\r\n", "a\r\nb\n", "x\n\n\ny\n", "a\nb\nc\nd\ne\nf\n", "b\nX\nd\nf\ng",
    ];
    for (const a of texts)
      for (const b of texts) {
        const count = chunks(a, b).length;
        let [there, back] = [a, b];
        for (let i = 0; i < count; i++) {
          there = withChange(there, b, chunks(there, b)[0]);
          back = withoutChange(a, back, lastOf(chunks(a, back)));
        }
        expect(there).toBe(b);
        expect(back).toBe(a);
      }
  });
});
