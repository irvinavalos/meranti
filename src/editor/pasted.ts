// Text that is pasted as it is, but could be something better in LaTeX: a table, or BibTeX entries.
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { entriesIn, type Written } from "../bibtex";

/** Longer ones are data, and belong in a file. */
const MOST_ROWS = 100;

export type Rows = string[][];

/** All as long as the longest. */
function even(rows: Rows): Rows | null {
  const kept = rows.filter((r) => r.some((c) => c !== ""));
  const width = Math.max(0, ...kept.map((r) => r.length));
  if (kept.length < 2 || kept.length > MOST_ROWS || width < 2) return null;
  return kept.map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
}

/** Of a line of a file with commas or the like, where quotes hold cells together. */
function cells(line: string, separator: string): string[] {
  const found = [""];
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && quoted && line[i + 1] === '"') (found[found.length - 1] += '"', i++);
    else if (c === '"' && (quoted || found.at(-1)!.trim() === "")) quoted = !quoted;
    else if (c === separator && !quoted) found.push("");
    else found[found.length - 1] += c;
  }
  return found.map((f) => f.trim());
}

const RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** What an office program copies, or Markdown. With `sure`, the user says it is a table, and commas will do. */
export function rowsIn(text: string, sure = false): Rows | null {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return null;
  if (lines.every((l) => l.includes("|")) && (sure || (RULE.test(lines[1]) && lines[1].includes("-")))) {
    return even(lines.filter((l) => !RULE.test(l)).map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())));
  }
  for (const separator of sure ? ["\t", ";", ","] : ["\t"]) {
    const rows = lines.map((l) => cells(l, separator));
    // Code that is indented has tabs too, but only at the start of its lines.
    if (rows.every((r) => r.length === rows[0].length && r.length > 1) && (sure || rows.some((r) => r[0] !== ""))) return even(rows);
  }
  return null;
}

/** The table in what a browser or an office program copies, if there is nothing else in it. */
export function rowsInHtml(html: string): Rows | null {
  if (!/<table[\s>]/i.test(html)) return null;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const table = body.querySelector("table");
  const plain = (e: Element | null) => (e?.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!table || table.querySelector("table") || plain(body) !== plain(table)) return null;
  return even([...table.rows].map((r) => [...r.cells].flatMap((c) => [plain(c), ...Array<string>(Math.min(c.colSpan, 50) - 1).fill("")])));
}

const isNumber = (c: string) => /^[+\-−]?[\d.,\s]*\d[\d.,\s]*%?$/.test(c);

const SPECIAL: Record<string, string> = { "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" };

/** For a cell; one that is LaTeX already stays. */
export function escapeCell(cell: string): string {
  if (/\\[A-Za-z]{2,}|\$[^$]*[^$\s]\$(?!\d)/.test(cell)) return cell.replace(/\$\{(?=\d)/g, "$ {");
  return cell.replace(/[\\~^]|[&%$#_{}]/g, (c) => SPECIAL[c] ?? `\\${c}`).replace(/−/g, "$-$");
}

/** The table that is open before the cursor, if any: only its rows are missing in a tabular. */
function openIn(before: string): "rows" | "tabular" | "all" {
  const last = (names: string) => [...before.matchAll(new RegExp(`\\\\(begin|end)\\{(?:${names})\\*?\\}`, "g"))].pop()?.[1] === "begin";
  return last("tabular[xy]?|tabulary|longtable|xltabular|tblr|array") ? "rows" : last("table|wraptable") ? "tabular" : "all";
}

/** A snippet with the rows as a table. */
export function tableOf(rows: Rows, before: string): string {
  const lines = rows.map((r) => `${r.map(escapeCell).join(" & ")} \\\\`);
  const place = openIn(before);
  if (place === "rows") return lines.join("\n");
  const [head, ...body] = rows;
  const named = !head.some(isNumber);
  const right = head.map((_, i) => (named ? body : rows).every((r) => r[i] === "" || isNumber(r[i])) && body.some((r) => r[i] !== ""));
  const tabular = [
    `\\begin{tabular}{${right.map((r) => (r ? "r" : "l")).join("")}}`,
    "\t\\toprule",
    ...lines.flatMap((l, i) => (i === 0 && named ? [`\t${l}`, "\t\\midrule"] : [`\t${l}`])),
    "\t\\bottomrule",
    "\\end{tabular}",
  ];
  if (place === "tabular") return tabular.join("\n");
  const line = before.slice(before.lastIndexOf("\n") + 1);
  return [...(line.trim() ? [""] : []), "\\begin{table}[htbp]", "\t\\centering", "\t\\caption{${1}}", "\t\\label{tab:${2}}", ...tabular.map((l) => `\t${l}`), "\\end{table}", "${0}"].join("\n");
}

export interface Pasted {
  /** Where the text is now. */
  from: number;
  to: number;
  what: { rows: Rows } | { entries: Written[] };
}

/** `offer` hears of what could be more than text. That is in the document already, so nothing is lost if the user goes on. */
export function noticesPasted(offer: (pasted: Pasted) => void): Extension {
  return EditorView.domEventHandlers({
    paste(e, view) {
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const entries = entriesIn(text);
      const rows = entries ? null : (rowsInHtml(e.clipboardData?.getData("text/html") ?? "") ?? rowsIn(text));
      if (!entries && !rows) return false;
      setTimeout(() => {
        const to = view.state.selection.main.head;
        const lf = text.replace(/\r\n?/g, "\n");
        const from = to - lf.length;
        if (from < 0 || view.state.doc.sliceString(from, to, "\n") !== lf) return;
        const doc = view.state.doc.toString();
        // In the preamble it can't be a table, but may be anything else.
        if (rows && doc.indexOf("\\begin{document}") >= from) return;
        offer({ from, to, what: entries ? { entries } : { rows: rows! } });
      });
      return false;
    },
  });
}
