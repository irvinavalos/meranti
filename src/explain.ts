// TeX's errors in plain words. Its own stay above them, as those are what a search finds.
import { sourceOf } from "./preamble";

const BRACES = "A } is missing, or one too many is there. It can be some lines above this one, where the command or group begins.";

const KNOWN: [RegExp, (...found: string[]) => string | null][] = [
  [/^Undefined control sequence (\\.+)/, (name) => {
    const line = sourceOf(name);
    return line ? `The preamble needs ${line} for ${name}.` : `LaTeX doesn't know ${name}. Check its spelling. If it belongs to a package, the preamble has to load that.`;
  }],
  [/^LaTeX Error: Environment (\S+) undefined/, (name) => {
    const line = sourceOf(`\\begin{${name}}`);
    return line ? `The preamble needs ${line} for this.` : `Check the spelling of ${name}. If it belongs to a package, the preamble has to load that.`;
  }],
  [/^Missing \$ inserted/, () => "Something here only works in a formula, such as _, ^ or \\alpha. Put it between dollar signs, or write \\_ if you want the sign itself."],
  [/^LaTeX Error: \\begin\{document\} ended by \\end\{(.+?)\}/, (end) => `There is no \\begin{${end}} for this \\end{${end}}, or its \\begin went wrong.`],
  [/^LaTeX Error: \\begin\{(.+?)\}.* ended by \\end\{(.+?)\}/, (begin, end) => `An \\end{${begin}} is missing before this \\end{${end}}, or one of the names is misspelled.`],
  [/^Misplaced alignment tab character &/, () => "& separates columns in tables and aligned formulas. Write \\& for the sign itself."],
  [/^Extra alignment tab/, () => "This row has more columns than the table or matrix. Check for one & too many, or a missing \\\\ at the end of the row before."],
  [/^(?:File ended while scanning|Paragraph ended before|Missing \} inserted|Extra \}|Too many \}|Argument of .* has an extra \})/, () => BRACES],
  [/^LaTeX Error: Can be used only in preamble/, () => "Move this line above \\begin{document}."],
  [/^LaTeX Error: Command (\\\S+) already defined/, (name) => `Something else has the name ${name}. Choose another, or replace it with \\renewcommand.`],
  [/^LaTeX Error: Missing \\begin\{document\}/, () => "There is text before \\begin{document}, where only settings and definitions can be."],
  [/^LaTeX Error: Something's wrong--perhaps a missing \\item/, () => "The text of a list has to come after an \\item."],
  [/^Double (superscript|subscript)/, (what) => (what === "superscript" ? "There are two ^ in a row. Use braces to say what belongs together, as in x^{a^b}." : "There are two _ in a row. Use braces to say what belongs together, as in x_{a_b}.")],
  [/^(?:LaTeX Error: |Package amsmath Error: )?\\(\S+) allowed only in math mode/, (name) => `\\${name} only works in a formula. Put it between dollar signs.`],
  [/(?:Could not read table file|LaTeX Error: File) [`'](.+?)'/, (file) => (/\.(?:sty|cls)$/.test(file) ? null : `There is no ${file}, seen from the folder of the document. If a script makes it, run that first.`)],
  [/^cannot open ".*\.xdv"/, () => "No page was made. The document may have no text yet."],
];

/** What an error means and what to do, or null if there is nothing useful to add. */
export function explain(message: string): string | null {
  for (const [pattern, say] of KNOWN) {
    const found = pattern.exec(message);
    if (found) return say(...found.slice(1));
  }
  return null;
}
