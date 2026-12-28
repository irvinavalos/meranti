import { Change, presentableDiff } from "@codemirror/merge";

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
