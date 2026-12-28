import { Text } from "@codemirror/state";
import { chunksOf } from "../git/chunks";

/** Lines from `0` up to but not including `1`, counted from 0. */
export type Range = readonly [number, number];

/**
 * A run of lines and where it is in each version. "both" means that both sides
 * made the same change. Put together, the segments cover every version exactly.
 */
export interface Segment {
  kind: "same" | "yours" | "theirs" | "both" | "conflict";
  base: Range;
  yours: Range;
  theirs: Range;
}

export interface Versions {
  base: string[];
  yours: string[];
  theirs: string[];
  /** Line ending for the result. */
  eol: "\n" | "\r\n";
}

type Eol = Versions["eol"] | "mixed" | null;

function eolOf(text: string): Eol {
  const all = text.split("\n").length - 1;
  const dos = text.split("\r\n").length - 1;
  return all === 0 ? null : dos === 0 ? "\n" : dos === all ? "\r\n" : "mixed";
}

/**
 * Split three versions into lines. A version that only uses other line endings
 * has no changes because of that; in a file that mixes them, each \r stays part
 * of its line.
 */
export function versions(base: string, yours: string, theirs: string): Versions {
  const [b, y, t] = [base, yours, theirs].map(eolOf);
  if ([b, y, t].includes("mixed"))
    return { base: base.split("\n"), yours: yours.split("\n"), theirs: theirs.split("\n"), eol: "\n" };
  const lines = (text: string) => text.split(/\r?\n/);
  // As with any change: if one side switched line endings, so does the result.
  const eol = (y === null || (t !== null && y === b) ? t : y) ?? b;
  return { base: lines(base), yours: lines(yours), theirs: lines(theirs), eol: eol === "\r\n" ? eol : "\n" };
}

interface Edit {
  base: Range;
  side: Range;
}

/** Changed runs of lines, each at least one equal line apart. */
function edits(base: string[], side: string[]): Edit[] {
  const [a, b] = [Text.of(base), Text.of(side)];
  // Chunks end one past the text if they include its last line.
  const line = (text: Text, at: number) => (at > text.length ? text.lines : text.lineAt(at).number - 1);
  return chunksOf(a, b).map((c) => {
    let [fromA, toA, fromB, toB] = [line(a, c.fromA), line(a, c.toA), line(b, c.fromB), line(b, c.toB)];
    while (fromA < toA && fromB < toB && base[fromA] === side[fromB]) fromA++, fromB++;
    while (fromA < toA && fromB < toB && base[toA - 1] === side[toB - 1]) toA--, toB--;
    return { base: [fromA, toA], side: [fromB, toB] };
  });
}

/** Compare both sides with their base. Like git, changes that touch are in conflict. */
export function segments({ base, yours, theirs }: Versions): Segment[] {
  const [ours, others] = [edits(base, yours), edits(base, theirs)];
  const out: Segment[] = [];
  let [i, j] = [0, 0];
  // Everything before these lines is in a segment already.
  let [atBase, atYours, atTheirs] = [0, 0, 0];
  const add = (kind: Segment["kind"], toBase: number, toYours: number, toTheirs: number) => {
    out.push({ kind, base: [atBase, toBase], yours: [atYours, toYours], theirs: [atTheirs, toTheirs] });
    [atBase, atYours, atTheirs] = [toBase, toYours, toTheirs];
  };
  const same = (until: number) => {
    const n = until - atBase;
    if (n > 0) add("same", until, atYours + n, atTheirs + n);
  };
  while (i < ours.length || j < others.length) {
    const start = Math.min(ours[i]?.base[0] ?? Infinity, others[j]?.base[0] ?? Infinity);
    same(start);
    const [firstI, firstJ] = [i, j];
    let end = start;
    let [growYours, growTheirs] = [0, 0];
    const grown = (e: Edit) => {
      end = Math.max(end, e.base[1]);
      return e.side[1] - e.side[0] - (e.base[1] - e.base[0]);
    };
    for (;;) {
      if (i < ours.length && ours[i].base[0] <= end) growYours += grown(ours[i++]);
      else if (j < others.length && others[j].base[0] <= end) growTheirs += grown(others[j++]);
      else break;
    }
    const toYours = atYours + (end - atBase) + growYours;
    const toTheirs = atTheirs + (end - atBase) + growTheirs;
    const equal =
      toYours - atYours === toTheirs - atTheirs &&
      yours.slice(atYours, toYours).every((line, n) => line === theirs[atTheirs + n]);
    add(j === firstJ ? "yours" : i === firstI ? "theirs" : equal ? "both" : "conflict", end, toYours, toTheirs);
  }
  same(base.length);
  return out;
}

export type Choice = "yours" | "theirs" | "both";

const blank = (line: string | undefined) => line === undefined || !line.trim();

/** The lines a conflict is replaced with. */
export function chosen({ base, yours, theirs }: Versions, s: Segment, choice: Choice): string[] {
  const [mine, other] = [yours.slice(...s.yours), theirs.slice(...s.theirs)];
  if (choice === "yours") return mine;
  if (choice === "theirs") return other;
  // Two versions of a paragraph are two paragraphs; without a blank line LaTeX would join them.
  const paragraph = blank(base[s.base[0] - 1]) && blank(base[s.base[1]]);
  const joined = mine.length > 0 && other.length > 0 && !blank(mine[mine.length - 1]) && !blank(other[0]);
  return paragraph && joined ? [...mine, "", ...other] : [...mine, ...other];
}

/** What the result starts with: every change that doesn't conflict, and the old text where they do. */
export function automatic(v: Versions, s: Segment): string[] {
  if (s.kind === "theirs") return v.theirs.slice(...s.theirs);
  if (s.kind === "same" || s.kind === "conflict") return v.base.slice(...s.base);
  return v.yours.slice(...s.yours);
}
