import { expect, it } from "vitest";
import { keyAt } from "./keyAt";

it("finds the key under the cursor", () => {
  const line = "See \\cite[p. 3]{knuth84, lamport} and \\cref{sec:one}.";
  const at = (part: string, bib = false) => keyAt(line, line.indexOf(part) + 1, bib);
  expect(at("knuth")).toEqual({ kind: "cite", name: "knuth84" });
  expect(at("lamport")).toEqual({ kind: "cite", name: "lamport" });
  expect(at("sec")).toEqual({ kind: "label", name: "sec:one" });
  expect(at("\\cref")).toEqual({ kind: "label", name: "sec:one" });
  expect(at("\\cite")).toBeNull(); // Which of the two?
  expect(at("and")).toBeNull();
});

it("finds entries of a bibliography, and links in brackets", () => {
  expect(keyAt("@book{knuth84,", 8, true)).toEqual({ kind: "cite", name: "knuth84" });
  expect(keyAt("\\hyperref[sec:a]{Text}", 12, false)).toEqual({ kind: "label", name: "sec:a" });
  expect(keyAt("\\href{a}{b}", 6, false)).toBeNull();
});
