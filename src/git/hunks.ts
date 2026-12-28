import type { Chunk } from "@codemirror/merge";

/** Which line `at` starts, counting from 0. Chunks end one past the text if they include its last line. */
const lineAt = (text: string, at: number) =>
  at > text.length ? text.split("\n").length : text.slice(0, at).split("\n").length - 1;

function replaceLines(text: string, from: number, to: number, by: string, byFrom: number, byTo: number): string {
  const lines = text.split("\n");
  const start = lineAt(text, from);
  const other = by.split("\n").slice(lineAt(by, byFrom), lineAt(by, byTo));
  lines.splice(start, lineAt(text, to) - start, ...other);
  return lines.join("\n");
}

type Range = Pick<Chunk, "fromA" | "toA" | "fromB" | "toB">;

/** The old text with only this change made. */
export const withChange = (old: string, now: string, c: Range): string =>
  replaceLines(old, c.fromA, c.toA, now, c.fromB, c.toB);

/** The new text with only this change undone. */
export const withoutChange = (old: string, now: string, c: Range): string =>
  replaceLines(now, c.fromB, c.toB, old, c.fromA, c.toA);
