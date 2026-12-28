// Finding things by a few of their letters, as in the command palette.

export interface Match {
  score: number;
  /** Which letters matched. */
  at: number[];
}

const isStart = (text: string, i: number) =>
  i === 0 || /[\s/._\-:]/.test(text[i - 1]) || (/[A-Z]/.test(text[i]) && /[a-z]/.test(text[i - 1]));

const NEXT = 8;
const START = 7;

/** Best way to find the letters of one word in `text`, in order. Prefers starts of words and unbroken runs. */
function matchWord(word: string, text: string): Match | null {
  const lower = text.toLowerCase();
  if (lower.length !== text.length) return null; // Rare letters that change length; their places would be off.
  // best[j]: the best match of the letters so far that ends at j.
  let best: (Match | null)[] = [];
  for (let i = 0; i < word.length; i++) {
    const row: (Match | null)[] = new Array(text.length).fill(null);
    let before: Match | null = null; // The best that ended somewhere earlier, with a gap.
    for (let j = i; j < text.length; j++) {
      if (i > 0 && j > 1 && best[j - 2] && (!before || best[j - 2]!.score > before.score)) before = best[j - 2];
      if (lower[j] !== word[i]) continue;
      const own = 1 + (isStart(text, j) ? START : 0);
      if (i === 0) row[j] = { score: own - Math.min(j, 10) * 0.1, at: [j] };
      else {
        const run = best[j - 1];
        const from = run && (!before || run.score + NEXT >= before.score) ? { m: run, bonus: NEXT } : before && { m: before, bonus: -1 };
        if (from) row[j] = { score: from.m.score + from.bonus + own, at: [...from.m.at, j] };
      }
    }
    best = row;
  }
  return best.reduce<Match | null>((a, b) => (b && (!a || b.score > a.score) ? b : a), null);
}

/** Every word of the query has to be there, in any order. */
export function fuzzy(query: string, text: string): Match | null {
  const at = new Set<number>();
  let score = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const found = matchWord(word, text);
    if (!found) return null;
    score += found.score;
    found.at.forEach((i) => at.add(i));
  }
  // Between equals, the shorter text is the closer match.
  return { score: score - text.length * 0.02, at: [...at].sort((a, b) => a - b) };
}

/** Best matches first; without a query, everything in its own order. */
export function rankBy<T>(query: string, items: readonly T[], text: (item: T) => string): { item: T; at: number[] }[] {
  if (!query.trim()) return items.map((item) => ({ item, at: [] }));
  return items
    .flatMap((item) => {
      const m = fuzzy(query, text(item));
      return m ? [{ item, at: m.at, score: m.score }] : [];
    })
    .sort((a, b) => b.score - a.score);
}
