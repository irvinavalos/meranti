// Finds words in the text of PDF pages, and where on the page they are.

/** A piece of text as PDF.js gives it. The place is in points from the page's top left corner. */
export interface Piece {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Whether a line ends after it. */
  ends: boolean;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageText {
  pieces: readonly Piece[];
  /** What is searched: small letters, without accents. */
  text: string;
  /** For each character of `text`, the piece it is from and the place in it; piece -1 for spaces in between. */
  from: readonly (readonly [piece: number, at: number])[];
}

const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function readPage(pieces: readonly Piece[]): PageText {
  let text = "";
  const from: [number, number][] = [];
  const space = () => {
    if (text && !text.endsWith(" ")) {
      text += " ";
      from.push([-1, 0]);
    }
  };
  pieces.forEach(({ str, ends }, n) => {
    let at = 0;
    for (const c of str) {
      if (/\s/.test(c)) space();
      else
        for (const p of plain(c)) {
          text += p;
          for (let i = 0; i < p.length; i++) from.push([n, at]);
        }
      at += c.length;
    }
    if (!ends) return;
    // A word that was divided at the end of a line is one word.
    if (/\p{L}[-‐\u00ad]$/u.test(text)) {
      text = text.slice(0, -1);
      from.pop();
    } else space();
  });
  return { pieces, text, from };
}

/** The boxes of each match, one for every piece it goes through. */
export function findOn({ pieces, text, from }: PageText, query: string): Box[][] {
  const wanted = plain(query).trim().replace(/\s+/g, " ");
  const found: Box[][] = [];
  if (!wanted) return found;
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
    const parts = new Map<number, [number, number]>();
    for (const [n, i] of from.slice(at, at + wanted.length)) {
      if (n < 0) continue;
      const part = parts.get(n);
      parts.set(n, part ? [part[0], i] : [i, i]);
    }
    found.push(
      Array.from(parts, ([n, [first, last]]) => {
        const { str, x, y, width, height } = pieces[n];
        // Letters differ in width, but not by enough to miss the word.
        const step = width / Math.max(1, str.length);
        return { x: x + first * step, y, width: (last + 1 - first) * step, height };
      }),
    );
  }
  return found;
}
