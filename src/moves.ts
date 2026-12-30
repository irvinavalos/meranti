// When a file moves, what names it has to change: \input, \includegraphics and the like.
import type { Document, FileChange, TextEdit } from "./api";
import { cleanPath, folderOf, isWithin, joinPath, movedPath, pathFrom } from "./paths";

const PICTURE = ["", ".pdf", ".png", ".jpg", ".jpeg", ".eps"];
const TEX = ["", ".tex"];
const ANY = [""];

/** Commands that name files in their last argument, the endings they may leave out, and how many arguments come before. */
const COMMANDS: [names: string, endings: string[], before: number][] = [
  ["input|include|includeonly|subfile|subfileinclude|InputIfFileExists|IfFileExists", TEX, 0],
  ["includegraphics|includesvg", [...PICTURE, ".svg"], 0],
  ["includepdf", ["", ".pdf"], 0],
  ["bibliography|addbibresource", ["", ".bib"], 0],
  ["usepackage|RequirePackage", ["", ".sty"], 0],
  ["documentclass|LoadClass", ["", ".cls"], 0],
  ["bibliographystyle", ["", ".bst"], 0],
  ["lstinputlisting|verbatiminput|VerbatimInput|pgfplotstabletypeset|pgfplotstableread|csvautotabular|csvautobooktabular", ANY, 0],
  ["inputminted|DTLloaddb|DTLloadrawdb", ANY, 1],
];
const ENDINGS = new Map(COMMANDS.flatMap(([names, endings]) => names.split("|").map((n) => [n, endings] as const)));

/** The command, its options, and the names in braces. */
const NAMING = new RegExp(
  COMMANDS.map(([names, , before]) => `\\\\(?:${names})(?![A-Za-z])\\*?(?:\\s*\\[[^\\]]*\\])*${"\\s*\\{[^{}]*\\}".repeat(before)}\\s*\\{[^{}]*\\}`).join("|"),
  "g",
);
const PATHS = /\\graphicspath\s*\{((?:\s*\{[^{}]*\})*)\s*\}/g;
/** Subfiles name their main file as an option. */
const SUBFILE = /\\documentclass\s*\[([^\]{}]*)\]\s*\{subfiles\}/g;
/** Data in drawings: \addplot table[x=a] {data.csv}; */
const TABLE = /\btable\s*(?:\[[^\]]*\])?\s*\{([^{}\\\n]*\.\w+)\}/g;

export interface Move {
  from: string;
  to: string;
}

/** A folder that names start from, before and after. */
interface Base {
  old: string;
  now: string;
}

/** The folders in \graphicspath, with where in the text they are. */
function pictureFolders(text: string, base: Base, moved: (p: string) => string) {
  return [...text.matchAll(PATHS)].flatMap((m) => {
    const start = m.index + m[0].indexOf(m[1], "\\graphicspath".length);
    return [...m[1].matchAll(/\{([^{}]*)\}/g)].flatMap((g) => {
      const old = cleanPath(joinPath(base.old, g[1].trim()));
      return old === null || /[\\#]/.test(g[1]) ? [] : [{ at: start + g.index + 1, written: g[1], base: { old, now: moved(old) } }];
    });
  });
}

/**
 * The names in a file that have to change. `path` is where the file was, and `mains` are the documents it is in,
 * as names start from their folder. `there` has all files as they were. `others` are the texts of those documents
 * that say in which folders pictures are.
 */
export function renamedIn(text: string, path: string, mains: readonly string[], there: ReadonlySet<string>, move: Move, others: readonly string[] = []): TextEdit[] {
  const moved = (p: string) => movedPath(p, move.from, move.to) ?? p;
  const own: Base = { old: folderOf(path), now: folderOf(moved(path)) };
  const bases: Base[] = [...mains.map((m) => ({ old: folderOf(m), now: folderOf(moved(m)) })), own];
  const edits: TextEdit[] = [];
  const change = (from: number, to: number, insert: string) => void (text.slice(from, to) !== insert && edits.push({ from, to, insert }));

  /** Folders in which pictures are looked for as well. */
  const pictures = [text, ...others].flatMap((t) => pictureFolders(t, bases[0], moved)).map((f) => f.base);
  for (const { at, written, base } of pictureFolders(text, bases[0], moved)) {
    if (cleanPath(joinPath(bases[0].now, written.trim())) !== base.now) change(at, at + written.length, `${pathFrom(bases[0].now, base.now)}/`);
  }

  const name = (written: string, at: number, endings: readonly string[], from: readonly Base[]) => {
    const plain = written.trim();
    if (!plain || /[\\#]/.test(plain)) return;
    for (const base of from) {
      for (const ending of endings) {
        const old = cleanPath(joinPath(base.old, plain + ending));
        if (old === null || !there.has(old)) continue;
        const now = moved(old);
        if (cleanPath(joinPath(base.now, plain + ending)) === now) return;
        // A picture that left the folder where it was looked for is named from the main file.
        const start = isWithin(now, base.now) || !pictures.includes(base) ? base.now : bases[0].now;
        const next = pathFrom(start, now);
        const whole = ending && next.toLowerCase().endsWith(ending) ? next.slice(0, -ending.length) : next;
        const lead = written.length - written.trimStart().length;
        change(at + lead, at + lead + plain.length, plain.startsWith("./") && !whole.startsWith("../") ? `./${whole}` : whole);
        return;
      }
    }
  };

  for (const m of text.matchAll(NAMING)) {
    const command = /^\\([A-Za-z]+)/.exec(m[0])![1];
    const open = m[0].lastIndexOf("{");
    let at = m.index + open + 1;
    const graphics = command.startsWith("include") && command !== "include" && command !== "includeonly";
    for (const part of m[0].slice(open + 1, -1).split(",")) {
      name(part, at, ENDINGS.get(command)!, graphics ? [...bases, ...pictures] : bases);
      at += part.length + 1;
    }
  }
  for (const m of text.matchAll(SUBFILE)) name(m[1], m.index + m[0].indexOf("[") + 1, TEX, [own]);
  for (const m of text.matchAll(TABLE)) name(m[1], m.index + m[0].lastIndexOf("{") + 1, ANY, bases);
  return edits.sort((a, b) => a.from - b.from);
}

/** Files that can name others. */
export const canName = (path: string) => /\.(?:tex|ltx|sty|cls|tikz|pgf)$/i.test(path);

/** What to change in which files, by where they are after the move. `texts` has them as they are before it. */
export function changesFor(move: Move, texts: ReadonlyMap<string, string>, documents: readonly Document[], there: ReadonlySet<string>): FileChange[] {
  const saysPictures = [...texts].filter(([, text]) => text.includes("\\graphicspath")).map(([path]) => path);
  return [...texts].flatMap(([path, text]) => {
    const within = documents.filter((d) => d.path === path || d.parts.includes(path));
    const others = saysPictures.filter((p) => p !== path && within.some((d) => d.path === p || d.parts.includes(p))).map((p) => texts.get(p)!);
    const edits = renamedIn(text, path, within.map((d) => d.path), there, move, others);
    return edits.length > 0 ? [changeOf(movedPath(path, move.from, move.to) ?? path, text, edits)] : [];
  });
}

/** The change to a file that is at `path` by now. Places in the edits count a line break as one, whatever it is. */
export function changeOf(path: string, old: string, edits: TextEdit[]): FileChange {
  let next = "";
  let at = 0;
  for (const e of edits) {
    next += old.slice(at, e.from) + e.insert;
    at = e.to;
  }
  const place = (i: number) => i - (old.slice(0, i).match(/\r\n/g)?.length ?? 0);
  return { path, old, new: next + old.slice(at), edits: edits.map(({ from, to, insert }) => ({ from: place(from), to: place(to), insert })) };
}
