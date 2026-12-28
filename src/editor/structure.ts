// Headings and environments of a LaTeX file, for folding and for knowing which section the cursor is in.
import type { Text } from "@codemirror/state";

export interface Heading {
  /** 0 for a part, 1 for a chapter, 2 for a section and so on. */
  level: number;
  title: string;
  /** Counted from 1. */
  line: number;
}

export interface Structure {
  headings: Heading[];
  /** What can be folded, by the line it starts on: the last line that is hidden with it. */
  folds: Map<number, number>;
}

const LEVELS = ["part", "chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"];
const TOKEN = new RegExp(`\\\\(?:(begin|end)\\s*\\{([^{}]*)\\}|(${LEVELS.join("|")})\\b\\*?)`, "g");
/** What is inside them isn't LaTeX. */
const LITERAL = /^(verbatim|Verbatim|lstlisting|minted|comment|filecontents)\*?$/;

/** The text of the argument that starts in `rest`, without its commands. */
function titleOf(rest: string): string {
  const open = /^\s*(?:\[[^\]]*\]\s*)?\{/.exec(rest);
  if (!open) return "";
  let depth = 1;
  let end = open[0].length;
  for (; end < rest.length && depth > 0; end++) {
    if (rest[end] === "\\") end++;
    else if (rest[end] === "{") depth++;
    else if (rest[end] === "}") depth--;
  }
  return rest
    .slice(open[0].length, depth === 0 ? end - 1 : end)
    .replace(/\\(?:label|index|footnote)\s*\{[^{}]*\}/g, "")
    .replace(/\\[A-Za-z@]+\*?\s*|\\(?=[^A-Za-z])|[{}]/g, "")
    .replace(/~/g, " ")
    .trim();
}

function read(doc: Text): Structure {
  const headings: Heading[] = [];
  const folds = new Map<number, number>();
  const fold = (from: number, to: number) => to > from && folds.set(from, Math.max(to, folds.get(from) ?? 0));
  /** Environments and headings that are still going on, innermost last. */
  const open: ({ env: string; line: number } | { level: number; line: number })[] = [];
  let literal: string | null = null;
  let number = 0;
  /** The last line with anything on it, so that blank lines stay between folded sections. */
  let filled = 0;

  /** Ends the headings inside the innermost environment, down to `level`. */
  const endHeadings = (level: number) => {
    for (let top = open.at(-1); top && "level" in top && top.level >= level; top = open.at(-1)) {
      fold(top.line, filled);
      open.pop();
    }
  };

  for (const text of doc.iterLines()) {
    number++;
    if (text.includes("\\")) {
      const comment: number = literal ? -1 : text.search(/(?<!\\)(?:\\\\)*%/);
      for (const m of (comment < 0 ? text : text.slice(0, comment + 1)).matchAll(TOKEN)) {
        const [all, edge, env, heading] = m;
        if (literal) {
          if (edge !== "end" || env !== literal) continue;
          literal = null;
        }
        if (heading) {
          const level = LEVELS.indexOf(heading);
          const title = titleOf(text.slice(m.index + all.length));
          if (!title) continue; // Such as in the definition of a command.
          endHeadings(level);
          open.push({ level, line: number });
          headings.push({ level, title, line: number });
        } else if (edge === "begin") {
          open.push({ env, line: number });
          if (LITERAL.test(env)) literal = env;
        } else {
          const at = open.findLastIndex((o) => "env" in o && o.env === env);
          if (at < 0) continue;
          // Whatever is unfinished inside it ends too; the line with \end stays visible.
          for (const inner of open.splice(at + 1)) if ("level" in inner) fold(inner.line, filled);
          fold(open.pop()!.line, number - 1);
        }
      }
    }
    if (text.trim()) filled = number;
  }
  for (const rest of open) if ("level" in rest) fold(rest.line, filled);
  return { headings, folds };
}

const known = new WeakMap<Text, Structure>();

/** Asked for many times per key press, but read only once. */
export function structureOf(doc: Text): Structure {
  let found = known.get(doc);
  if (!found) known.set(doc, (found = read(doc)));
  return found;
}

/** The headings that a line is under, outermost first. */
export function headingsAt(headings: readonly Heading[], line: number): Heading[] {
  const path: Heading[] = [];
  for (const h of headings) {
    if (h.line > line) break;
    while (path.length > 0 && path[path.length - 1].level >= h.level) path.pop();
    path.push(h);
  }
  return path;
}
