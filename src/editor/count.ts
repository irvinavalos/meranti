// Counts the words of a file and of a whole document.
import { proseWords } from "./prose";

/** Accents and hyphens written as commands would hide the words they are in. */
const readable = (text: string) =>
  text
    .replace(/\\-/g, "")
    .replace(/\{?\\(?:["'`^~=.]\s*|[bcdHkruv](?=\s*\{)\s*)\{?\\?([A-Za-z])\}{0,2}/g, "$1")
    .replace(/\{?\\(ss|o|O|l|L|ae|AE|oe|OE|aa|AA)(?![A-Za-z])(?:\{\}|\})?/g, "$1");

/** With headings, captions and footnotes, but without maths. */
export const countWords = (text: string) => proseWords(readable(text)).length;

const INCLUDE = /\\(input|include|subfile|subfileinclude|(?:sub)?import)\*?\s*\{([^{}]*)\}(?:\s*\{([^{}]*)\})?/g;

/** Paths in the project that a file takes text from, as they may be meant. `folder` is that of the main file. */
export function includes(text: string, file: string, folder: string): string[][] {
  const own = file.slice(0, file.lastIndexOf("/") + 1);
  const live = text.replace(/(^|[^\\])((?:\\\\)*)%.*/g, "$1$2");
  return [...live.matchAll(INCLUDE)].map(([, command, first, second]) => {
    const name = (command.endsWith("import") ? `${first}/${second ?? ""}` : first).trim();
    const full = /\.\w+$/.test(name) ? [name, `${name}.tex`] : [`${name}.tex`];
    return [folder, own].flatMap((from) => full.map((n) => clean(from + n)));
  });
}

function clean(path: string): string {
  const parts: string[] = [];
  for (const p of path.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

/** The words of each file that the document is made of, in the order they come. `there` are all files of the project. */
export async function countDocument(main: string, there: ReadonlySet<string>, read: (path: string) => Promise<string>) {
  const counts = new Map<string, number>();
  const folder = main.slice(0, main.lastIndexOf("/") + 1);
  const visit = async (path: string) => {
    if (counts.has(path)) return;
    counts.set(path, 0);
    const text = await read(path);
    counts.set(path, countWords(text));
    for (const maybe of includes(text, path, folder)) {
      const found = maybe.find((p) => there.has(p));
      // Drawings and the like have no text.
      if (found && /\.(tex|ltx)$/i.test(found)) await visit(found);
    }
  };
  await visit(main);
  return [...counts].map(([path, words]) => ({ path, words }));
}
