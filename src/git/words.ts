import { Change, diff, presentableDiff } from "@codemirror/merge";

const isWord = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}\p{M}]/u.test(c);

/** Differences between two texts, widened to whole words. */
export function wordDiff(a: string, b: string): Change[] {
  const out: Change[] = [];
  for (const c of presentableDiff(a, b, { scanLimit: 5000, timeout: 200 })) {
    let { fromA, toA, fromB, toB } = c;
    // Text beside a change is equal in both, so both sides grow by the same amount.
    if (isWord(a[fromA]) || isWord(b[fromB])) while (fromA > 0 && fromB > 0 && isWord(a[fromA - 1])) fromA--, fromB--;
    if (isWord(a[toA - 1]) || isWord(b[toB - 1])) while (toA < a.length && toB < b.length && isWord(a[toA])) toA++, toB++;
    const last = out[out.length - 1];
    // Two changes in one word have grown into each other.
    if (last && fromA <= last.toA) out[out.length - 1] = new Change(last.fromA, Math.max(toA, last.toA), last.fromB, Math.max(toB, last.toB));
    else out.push(new Change(fromA, toA, fromB, toB));
  }
  return out;
}

/** Changed runs of lines, as line numbers. Null if there are too many different lines to compare. */
export function lineChanges(a: string[], b: string[]): readonly Change[] | null {
  // Give each different line its own character, then compare those.
  const codes = new Map<string, string>();
  const encode = (lines: string[]) =>
    lines
      .map((line) => {
        let code = codes.get(line);
        if (!code) {
          const n = codes.size + 1;
          code = String.fromCharCode(n < 0xd800 ? n : n + 0x800); // Not half of a pair.
          codes.set(line, code);
        }
        return code;
      })
      .join("");
  const [codedA, codedB] = [encode(a), encode(b)];
  return codes.size < 0xf000 ? diff(codedA, codedB, { scanLimit: 5000, timeout: 200 }) : null;
}

/** Beyond this, comparing word by word is too slow to be exact. */
const LARGE = 20_000;

/**
 * Differences between two files, as whole words. Compares lines first: word by
 * word, a long file with many edits would end up as one big difference.
 */
export function fileDiff(a: string, b: string): Change[] {
  const [linesA, linesB] = [a.split("\n"), b.split("\n")];
  const runs = lineChanges(linesA, linesB);
  if (!runs) return wordDiff(a, b);
  const starts = (lines: string[]) => {
    const at = [0];
    for (const line of lines) at.push(at[at.length - 1] + line.length + 1);
    return at;
  };
  const [startA, startB] = [starts(linesA), starts(linesB)];

  // Blank lines match any other blank line. Compare across them if possible,
  // so that a new paragraph isn't taken for a rewrite of the one before.
  const joined: Change[] = [];
  for (const run of runs) {
    const last = joined[joined.length - 1];
    const blank = last && linesA.slice(last.toA, run.fromA).every((line) => !line.trim());
    if (blank && startA[run.toA] - startA[last.fromA] < LARGE && startB[run.toB] - startB[last.fromB] < LARGE)
      joined[joined.length - 1] = new Change(last.fromA, run.toA, last.fromB, run.toB);
    else joined.push(run);
  }

  return joined.flatMap((run) => {
    // Without a line after it, the line break that differs is the one before.
    const back = run.toA === linesA.length && run.toB === linesB.length && run.fromA > 0 && run.fromB > 0 ? 1 : 0;
    const [fromA, fromB] = [startA[run.fromA] - back, startB[run.fromB] - back];
    return wordDiff(a.slice(fromA, startA[run.toA]), b.slice(fromB, startB[run.toB])).map(
      (c) => new Change(c.fromA + fromA, c.toA + fromA, c.fromB + fromB, c.toB + fromB),
    );
  });
}
