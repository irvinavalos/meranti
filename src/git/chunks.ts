import { Change, Chunk } from "@codemirror/merge";
import type { Text } from "@codemirror/state";
import { fileDiff } from "./words";

/** Start of the first changed line, on both sides. */
function startOf(a: Text, b: Text, atA: number, atB: number): [number, number] {
  const [lineA, lineB] = [a.lineAt(atA), b.lineAt(atB)];
  // Text added or removed after a line break belongs to the next line.
  return lineA.to === atA && lineB.to === atB && atA < a.length && atB < b.length
    ? [atA + 1, atB + 1]
    : [lineA.from, lineB.from];
}

/** Start of the line after the last changed one; one past the text if there is none. */
function endOf(a: Text, b: Text, atA: number, atB: number): [number, number] {
  const [lineA, lineB] = [a.lineAt(atA), b.lineAt(atB)];
  return lineA.from === atA && lineB.from === atB ? [atA, atB] : [lineA.to + 1, lineB.to + 1];
}

const relative = (c: Change, a: number, b: number) => new Change(c.fromA - a, c.toA - a, c.fromB - b, c.toB - b);

/**
 * Groups of changed lines, each separated from the next by at least one equal
 * line. CodeMirror's own grouping wants two, but LaTeX paragraphs are usually
 * one long line with one blank line between them.
 */
export function chunksOf(a: Text, b: Text): readonly Chunk[] {
  const chunks: Chunk[] = [];
  const changes = fileDiff(a.toString(), b.toString());
  for (let i = 0; i < changes.length; i++) {
    const [fromA, fromB] = startOf(a, b, changes[i].fromA, changes[i].fromB);
    let [toA, toB] = endOf(a, b, changes[i].toA, changes[i].toB);
    const inside = [relative(changes[i], fromA, fromB)];
    for (; i + 1 < changes.length; i++) {
      const next = changes[i + 1];
      const [nextA, nextB] = startOf(a, b, next.fromA, next.fromB);
      if (nextA > toA && nextB > toB) break;
      inside.push(relative(next, fromA, fromB));
      [toA, toB] = endOf(a, b, next.toA, next.toB);
    }
    chunks.push(new Chunk(inside, fromA, Math.max(fromA, toA), fromB, Math.max(fromB, toB)));
  }
  return chunks;
}

// The package has no option for this, and builds the chunks of a read-only view only here.
Chunk.build = chunksOf;
