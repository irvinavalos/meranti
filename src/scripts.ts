// Scripts: which files are some, what runs them, and what they print.

/** What a kind of script is run with, unless the user chose another program. */
export const LANGUAGES = {
  python: { name: "Python", files: /\.py$/i, program: "python3" },
  r: { name: "R", files: /\.r$/i, program: "Rscript" },
  julia: { name: "Julia", files: /\.jl$/i, program: "julia" },
  octave: { name: "Octave", files: /\.m$/i, program: "octave" },
} as const;
export type Language = keyof typeof LANGUAGES;
export const ALL_LANGUAGES = Object.keys(LANGUAGES) as Language[];

export const languageOf = (path: string): Language | null => ALL_LANGUAGES.find((l) => LANGUAGES[l].files.test(path)) ?? null;

/** Programs the user chose, by language. An empty one means the usual. */
export type Programs = { [L in Language]?: string };
export const readPrograms = (stored: Record<string, unknown>): Programs =>
  Object.fromEntries(ALL_LANGUAGES.flatMap((l) => (typeof stored[l] === "string" ? [[l, stored[l]]] : [])));
export const programOf = (language: Language, programs: Programs) => programs[language]?.trim() || LANGUAGES[language].program;

/** More than this is slow to show, and nobody reads it. */
const MOST = 60_000;

/** Adds what was printed. A lone \r goes back to the start of the line, as progress bars do. */
export function addOutput(before: string, piece: string): string {
  // A \r at the very end waits for what follows.
  const all = before + piece.replace(/\x1b\[[\d;?]*[A-Za-z]/g, "");
  const from = before.lastIndexOf("\n") + 1;
  const text = all.slice(0, from) + all.slice(from).replace(/\r\n/g, "\n").replace(/[^\n]*\r(?=[^\n])/g, "");
  if (text.length <= MOST) return text;
  const cut = text.indexOf("\n", text.length - MOST) + 1 || text.length - MOST;
  return `[The start was left out.]\n${text.slice(cut)}`;
}

export interface Piece {
  text: string;
  /** The place it names, if that is in the project. */
  at?: { file: string; line: number };
}

/** Divides output at the places in files that it names, which are shortened. */
export function placesIn(text: string, root: string): Piece[] {
  const pieces: Piece[] = [];
  let done = 0;
  for (const m of text.matchAll(/File "([^"\n]+)", line (\d+)|((?:[\w.~-]*\/)*[\w.-]+\.(?:py|jl|r|m)):(\d+)/gi)) {
    const named = m[1] ?? m[3];
    const path = named.replace(/^\.\//, "").replace(/\/(\.\/)+/g, "/");
    const file = path.startsWith(root + "/") ? path.slice(root.length + 1) : path;
    if (/^[/<~]|(^|\/)\.\.(\/|$)/.test(file) || languageOf(file) === null) continue;
    if (m.index > done) pieces.push({ text: text.slice(done, m.index) });
    done = m.index + m[0].length;
    pieces.push({ text: m[0].replace(named, () => file), at: { file, line: Number(m[2] ?? m[4]) } });
  }
  if (done < text.length || pieces.length === 0) pieces.push({ text: text.slice(done) });
  return pieces;
}

/** What to do about a failure that beginners often meet. */
export function hintFor(output: string, program: string, environment: string | null): string | null {
  const missing = /^ModuleNotFoundError: No module named '([^'.]+)/m.exec(output)?.[1];
  if (missing && environment)
    return `The project's Python environment, ${environment}, doesn't have the package ${missing}. Install it there, for example with this in a terminal: ${environment}/bin/pip install ${missing}`;
  return missing
    ? `Python (${program}) doesn't have the package ${missing}. Install it, or make an environment called .venv in the project folder, which Underleaf then uses by itself.`
    : null;
}
