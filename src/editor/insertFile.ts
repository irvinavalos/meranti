// Putting a file of the project into the text, from the list of files.
import { figureSnippet } from "./figure";

const TABLE = /\.(?:csv|tsv)$/i;
/** More rows than this don't fit on a page. */
const MOST_ROWS = 45;

export const canInsert = (path: string) => /\.(?:tex|png|jpe?g|pdf|csv|tsv)$/i.test(path);
export const isTable = (path: string) => TABLE.test(path);

/** The way from a folder to a file, as LaTeX wants it. */
export function pathFrom(folder: string, path: string): string {
  const from = folder ? folder.split("/") : [];
  const to = path.split("/");
  while (from.length > 0 && to.length > 1 && from[0] === to[0]) (from.shift(), to.shift());
  return [...from.map(() => ".."), ...to].join("/");
}

/** A snippet for a table that is read from a file each time. Throws what is in the way, as a sentence. */
export function tableSnippet(rel: string, text: string): string {
  const name = rel.slice(rel.lastIndexOf("/") + 1);
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error(`${name} has no rows below its first line.`);
  if (lines.length - 1 > MOST_ROWS) throw new Error(`${name} has ${lines.length - 1} rows, which is too long for a table on one page. The snippet “plot” can draw it instead.`);
  const [separator, is] = ([["\t", "tab"], [";", "semicolon"], [",", "comma"]] as const).find(([s]) => lines[0].includes(s)) ?? [",", "comma"];
  const rows = lines.map((l) => l.split(separator).map((c) => c.trim()));
  const [head, ...body] = rows;
  if (text.includes('"') || rows.some((r) => r.length !== head.length)) throw new Error(`${name} has quoted cells or rows of different lengths, which LaTeX can't read as a table.`);
  const odd = lines.join("").match(/[%#&$\\{}^~]/)?.[0] ?? head.join("").match(/[=[\]/.]/)?.[0] ?? body.flat().find((c) => c.includes("_")) ?? (new Set(head).size < head.length || head.includes("") ? "a column without a name of its own" : null);
  if (odd) throw new Error(`${name} contains ${odd}, which LaTeX can't take from a file as it is.`);
  const isNumber = (c: string) => c === "" || /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(c);
  if (head.every(isNumber)) throw new Error(`The first line of ${name} has to name the columns.`);
  const styles = head.flatMap((column, i) => {
    const own = [column.includes("_") && `column name={${column.replaceAll("_", "\\_")}}`, !body.every((r) => isNumber(r[i])) && "string type"].filter(Boolean);
    return own.length > 0 ? [`\t\tcolumns/${column}/.style={${own.join(", ")}},`] : [];
  });
  return [
    "\\begin{table}[htbp]",
    "\t\\centering",
    "\t\\caption{${1}}",
    `\t\\label{tab:\${2:${name.replace(/\.\w+$/, "")}}}`,
    "\t\\pgfplotstabletypeset[",
    `\t\tcol sep=${is},`,
    "\t\tevery head row/.style={before row=\\toprule, after row=\\midrule},",
    "\t\tevery last row/.style={after row=\\bottomrule},",
    ...styles,
    `\t]{${rel}}`,
    "\\end{table}",
    "${0}",
  ].join("\n");
}

/** `folder` is that of the main file, `text` what a table has in it, and `line` what stands before the cursor. */
export function insertionOf(path: string, folder: string, text: string, before: string): string {
  const rel = pathFrom(folder, path);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  const start = line.trim() ? "\n" : "";
  if (/\.tex$/i.test(path)) return `${start}\\input{${rel.slice(0, -4)}}\n`;
  if (isTable(path)) return start + tableSnippet(rel, text);
  // In the way of the app's own snippets, where each place has a number.
  return figureSnippet([rel], before, line).replace("${}", "${1}").replace(/\$\{(?!1\})([^}]+)\}/, "${2:$1}").replace("${}", "${0}");
}
