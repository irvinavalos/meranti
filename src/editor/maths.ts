// Finds the formula around the cursor and turns it into something KaTeX can draw.

export interface Formula {
  from: number;
  to: number;
  /** For KaTeX. */
  tex: string;
  display: boolean;
}

/** Environments that are formulas by themselves, and what KaTeX has for them; null for none around it. */
const ENVIRONMENTS: Record<string, string | null> = {
  equation: null, math: null, displaymath: null, dmath: null, align: "aligned", flalign: "aligned", alignat: "alignedat", eqnarray: "aligned", gather: "gathered", multline: "gathered",
};
const NAMES = Object.keys(ENVIRONMENTS).join("|");
const TOKEN = new RegExp(`\\\\begin\\{(${NAMES})(\\*?)\\}|\\\\([()[\\]])|\\\\[^A-Za-z]|%.*|\\$\\$|\\$`, "g");

/** What a formula ends with, from after its start. */
function endOf(text: string, from: number, close: string): number {
  for (let i = from; i < text.length; i++) {
    if (text.startsWith(close, i)) return i;
    if (text[i] === "\\") i++;
    else if (text[i] === "%") {
      const end = text.indexOf("\n", i);
      if (end < 0) return -1;
      i = end;
    }
  }
  return -1;
}

/** The formula that `at` is in, or right beside. */
export function formulaAt(text: string, at: number): Formula | null {
  // No formula goes past a blank line, so nothing before one matters.
  let start = 0;
  for (const m of text.slice(0, at).matchAll(/\n[ \t]*\r?\n/g)) start = m.index + m[0].length;
  const ahead = /\n[ \t]*\r?\n/.exec(text.slice(at));
  const part = text.slice(start, ahead ? at + ahead.index : text.length);
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(part)); ) {
    const open = m[0];
    if (start + m.index > at) return null;
    const close = m[1] ? `\\end{${m[1]}${m[2]}}` : { "\\(": "\\)", "\\[": "\\]", $: "$", $$: "$$" }[open];
    if (!close) continue;
    const inside = m.index + open.length;
    const end = endOf(part, inside, close);
    if (end < 0) return null;
    TOKEN.lastIndex = end + close.length;
    if (start + TOKEN.lastIndex < at) continue;
    const tex = readable(part.slice(inside, end), m[1]);
    return tex.trim() ? { from: start + m.index, to: start + TOKEN.lastIndex, tex, display: open !== "$" && open !== "\\(" } : null;
  }
  return null;
}

/** Without what only matters for the numbers, and with an environment KaTeX has. */
function readable(tex: string, environment: string | undefined): string {
  const plain = tex
    .replace(/(^|[^\\])%.*\n?/g, "$1")
    .replace(/\\(?:label|vspace|hspace)\*?\s*\{[^{}]*\}/g, "")
    .replace(/\\(?:eq)?ref\*?\s*\{[^{}]*\}/g, "?")
    .replace(/\\(?:nonumber|notag|allowdisplaybreaks|displaylimits)(?![A-Za-z])/g, "")
    .replace(/\\(?:mbox|textnormal)(?![A-Za-z])/g, "\\text")
    .replace(/\\(begin|end)\s*\{(?:split|dcases)\}/g, (all, word: string) => (all.includes("split") ? `\\${word}{aligned}` : all));
  const other = environment && ENVIRONMENTS[environment];
  // A break at the end would add an empty line.
  return other ? `\\begin{${other}}${plain.replace(/\\\\\s*$/, "")}\\end{${other}}` : plain;
}

/** From the `{` at `at` to its `}`. */
function braced(text: string, at: number): string | null {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(at + 1, i);
  }
  return null;
}

const DEFINITION = /\\(?:(?:re|provide)?(?:new)?command|DeclareRobustCommand)\*?\s*(?:\{\s*(\\[A-Za-z]+)\s*\}|(\\[A-Za-z]+))\s*(?:\[\d\]\s*)?(\[[^\]]*\]\s*)?(?=\{)|\\DeclareMathOperator(\*?)\s*(?:\{\s*(\\[A-Za-z]+)\s*\}|(\\[A-Za-z]+))\s*(?=\{)|\\def\s*(\\[A-Za-z]+)(?:#\d)*(?=\{)/g;

/** The commands a text defines, as KaTeX takes them. Those with an optional argument can't be. */
export function macrosIn(text: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const m of text.replace(/(^|[^\\])%.*/g, "$1").matchAll(DEFINITION)) {
    const body = braced(m.input, m.index + m[0].length);
    if (body === null || m[3]) continue;
    const operator = m[5] ?? m[6];
    if (operator) found[operator] = `\\operatorname${m[4]}{${body}}`;
    else found[m[1] ?? m[2] ?? m[7]] = body.replace(/\\ensuremath(?![A-Za-z])/g, "").replace(/\\xspace(?![A-Za-z])/g, "");
  }
  return found;
}
