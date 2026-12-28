import { describe, expect, it } from "vitest";
import { automatic, chosen, segments, versions, type Choice } from "./chunks";

/** Kinds of the segments that aren't the same everywhere. */
const kinds = (b: string, y: string, t: string) =>
  segments(versions(b, y, t)).map((s) => s.kind).filter((k) => k !== "same");

/** The merged text, with this choice for every conflict. */
function merge(b: string, y: string, t: string, choice?: Choice): string {
  const v = versions(b, y, t);
  return segments(v)
    .flatMap((s) => (s.kind === "conflict" && choice ? chosen(v, s, choice) : automatic(v, s)))
    .join(v.eol);
}

describe("segments", () => {
  it("applies changes in different places from both sides", () => {
    const [b, y, t] = ["a\nb\nc\nd\n", "A\nb\nc\nd\n", "a\nb\nc\nD\ne\n"];
    expect(kinds(b, y, t)).toEqual(["yours", "theirs"]);
    expect(merge(b, y, t)).toBe("A\nb\nc\nD\ne\n");
  });

  it("keeps neighbouring paragraphs apart", () => {
    expect(merge("one\n\ntwo\n", "ONE\n\ntwo\n", "one\n\nTWO\n")).toBe("ONE\n\nTWO\n");
  });

  it("finds a conflict where changes overlap or touch", () => {
    expect(kinds("a\nb\nc", "a\nY\nc", "a\nT\nc")).toEqual(["conflict"]);
    expect(kinds("a\nb\nc\nd", "a\nY\nc\nd", "a\nb\nT\nd")).toEqual(["conflict"]);
    // Yours changes two places that theirs replaces as a whole.
    const [b, y, t] = ["a\nb\nc\nd\ne", "a\nB\nc\nD\ne", "a\nnew\ne"];
    expect(kinds(b, y, t)).toEqual(["conflict"]);
    expect(merge(b, y, t, "yours")).toBe(y);
    expect(merge(b, y, t, "theirs")).toBe(t);
  });

  it("takes the same edit on both sides once", () => {
    expect(kinds("a\nb\nc", "a\nX\nc", "a\nX\nc")).toEqual(["both"]);
    expect(merge("a\nb\nc", "a\nX\nc", "a\nX\nc")).toBe("a\nX\nc");
  });

  it("handles deletions", () => {
    expect(merge("a\nb\nc\nd\n", "a\nc\nd\n", "a\nb\nc\nD\n")).toBe("a\nc\nD\n");
    expect(kinds("a\nb\nc\n", "a\nc\n", "a\nB\nc\n")).toEqual(["conflict"]);
    expect(merge("a\nb\nc\n", "a\nc\n", "a\nB\nc\n", "yours")).toBe("a\nc\n");
    expect(merge("a\nb\nc\n", "a\nc\n", "a\nc\n")).toBe("a\nc\n");
  });

  it("handles an empty base, as when both sides added the file", () => {
    expect(kinds("", "mine\n", "other\n")).toEqual(["conflict"]);
    expect(merge("", "mine\n", "other\n", "theirs")).toBe("other\n");
    expect(kinds("", "same\n", "same\n")).toEqual(["both"]);
  });

  it("covers all three versions exactly, whatever they are", () => {
    const texts = [
      "", "\n", "a", "a\n", "a\nb\nc\n", "b\na\n", "\n\na\n\nb\n\n", "a\nx\nb\ny\nc", "A\nx\nB\ny\nC\n",
      "a\n\nb\n\nc", "x\n\n\ny\n", "c\nb\na", "a\r\nb\r\n", "a\r\nb\n",
    ];
    for (const b of texts)
      for (const y of texts)
        for (const t of texts) {
          const v = versions(b, y, t);
          const found = segments(v);
          for (const side of ["base", "yours", "theirs"] as const) {
            let at = 0;
            for (const s of found) {
              expect(s[side][0]).toBe(at);
              at = s[side][1];
            }
            expect(at).toBe(v[side].length);
          }
          for (const s of found) {
            const [bl, yl, tl] = [v.base.slice(...s.base), v.yours.slice(...s.yours), v.theirs.slice(...s.theirs)];
            if (s.kind === "same" || s.kind === "theirs") expect(yl).toEqual(bl);
            if (s.kind === "same" || s.kind === "yours") expect(tl).toEqual(bl);
            if (s.kind === "both") expect(yl).toEqual(tl);
          }
          // One side unchanged: the result is the other side.
          if (b === y) expect(merge(b, y, t)).toBe(t);
          if (b === t) expect(merge(b, y, t)).toBe(y);
        }
  });
});

describe("choosing both", () => {
  it("puts yours first", () => {
    expect(merge("a\nb\nc", "a\nY\nc", "a\nT\nc", "both")).toBe("a\nY\nT\nc");
  });
  it("keeps two versions of a paragraph separate paragraphs", () => {
    expect(merge("a\n\nb\n\nc", "a\n\nY\n\nc", "a\n\nT\n\nc", "both")).toBe("a\n\nY\n\nT\n\nc");
  });
});

describe("line endings", () => {
  it("doesn't call other line endings a change", () => {
    expect(merge("a\r\nb\r\nc\r\n", "A\r\nb\r\nc\r\n", "a\r\nb\r\nC\r\n")).toBe("A\r\nb\r\nC\r\n");
    expect(kinds("a\nb\nc\n", "a\r\nb\r\nc\r\n", "a\nb\nC\n")).toEqual(["theirs"]);
    expect(merge("a\nb\nc\n", "a\r\nb\r\nc\r\n", "a\nb\nC\n")).toBe("a\r\nb\r\nC\r\n");
    expect(merge("a\nb\nc\n", "A\nb\nc\n", "a\r\nb\r\nc\r\n")).toBe("A\r\nb\r\nc\r\n");
  });
  it("keeps mixed ones where they are", () => {
    expect(merge("a\r\nb\nc\n", "a\r\nb\nY\n", "a\r\nb\nc\n")).toBe("a\r\nb\nY\n");
  });
});
