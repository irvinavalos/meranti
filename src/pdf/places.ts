// Where the user was in each PDF. Kept on this computer, so that it is there after a restart.

export interface Seen {
  /** Counted from 1. */
  page: number;
  /** How far down the page the top of the window is, as a share of it. */
  down: number;
}

const KEY = "pdf.places";
const MOST = 60;

const isSeen = (v: unknown): v is [string, number, number] =>
  Array.isArray(v) && typeof v[0] === "string" && Number.isInteger(v[1]) && v[1] >= 1 && typeof v[2] === "number" && Number.isFinite(v[2]);

function all(): [string, number, number][] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isSeen) : [];
  } catch {
    return [];
  }
}

export function placeIn(pdf: string): Seen | null {
  const found = all().find(([name]) => name === pdf);
  return found ? { page: found[1], down: found[2] } : null;
}

/** The last used first. */
export function keepPlace(pdf: string, { page, down }: Seen) {
  try {
    localStorage.setItem(KEY, JSON.stringify([[pdf, page, Math.round(down * 1e4) / 1e4], ...all().filter(([name]) => name !== pdf)].slice(0, MOST)));
  } catch (e) {
    console.error(e); // Only a convenience.
  }
}
