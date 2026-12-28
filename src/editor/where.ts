// Whether a place in a LaTeX file is in maths, also while its formula isn't finished.

/** `other` is for what is neither, such as labels, comments and listings. */
export type Where = "maths" | "prose" | "other";

const MATHS = /^(?:equation|align|alignat|flalign|gather|multline|eqnarray|math|displaymath|dmath|tikzcd)\*?$/;
const LITERAL = /^(?:verbatim|lstlisting|minted|comment)\*?$/;
/** Commands by what is in their braces. */
const PROSE = "text|textnormal|textrm|textbf|textit|textsf|texttt|mbox|intertext|shortintertext|footnote|caption|emph";
const NAMES = "label|[A-Za-z]*ref|[A-Za-z]*cite[A-Za-z]*|input|include|includegraphics|bibliography|bibliographystyle|addbibresource|usepackage|documentclass|usetikzlibrary|url|href|pagestyle|thispagestyle";
/** What such a line defines is mostly used in maths, and is left as it is typed. */
const DEFINES = "(?:re|provide)?newcommand|providecommand|renewcommand|DeclareMathOperator|DeclarePairedDelimiter|def";
const TOKEN = new RegExp(
  `\\\\(begin|end)\\s*\\{([^{}]*)(\\}?)|\\\\(?:(${PROSE})|(${NAMES})|(ensuremath)|(${DEFINES}))(?![A-Za-z])\\*?\\s*(?:\\[[^\\]]*\\])*\\s*(\\{?)|\\\\[()[\\]]|\\\\[^]|%.*|\\$\\$?|[{}]`,
  "g",
);

export function whereAt(text: string, at: number): Where {
  // No formula goes past a blank line, so nothing before one matters, except in listings.
  const before = text.slice(0, at);
  const listing = [...before.matchAll(/\\(begin|end)\{(verbatim|lstlisting|minted|comment)\*?\}/g)].at(-1);
  if (listing?.[1] === "begin") return "other";
  const start = Math.max(0, ...[...before.matchAll(/\n[ \t]*\r?\n/g)].slice(-1).map((m) => m.index + m[0].length));
  const part = before.slice(start);
  /** What is open, by what closes it. */
  const open: { is: Where; close: string }[] = [];
  const now = () => open.at(-1)?.is ?? "prose";
  const closes = () => open.at(-1)?.close;
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(part)); ) {
    const [all, edge, name, closed, prose, names, ensure, defines, brace] = m;
    if (edge) {
      if (!closed) return "other"; // The name is being typed.
      if (edge === "begin") open.push({ is: MATHS.test(name) ? "maths" : LITERAL.test(name) ? "other" : now(), close: name });
      else {
        const from = open.findLastIndex((o) => o.close === name);
        if (from >= 0) open.length = from;
      }
    } else if (defines) {
      const end = part.indexOf("\n", m.index);
      if (end < 0) return "maths";
      TOKEN.lastIndex = end;
    } else if (prose || names || ensure) {
      if (brace) open.push({ is: prose ? "prose" : ensure ? "maths" : "other", close: "}" });
    } else if (all.startsWith("%")) {
      if (TOKEN.lastIndex === part.length) return "other";
    } else if (all === "{") open.push({ is: now(), close: "}" });
    else if (all === "}") {
      if (closes() === "}") open.pop();
    } else if (all === "\\(" || all === "\\[") open.push({ is: "maths", close: all === "\\(" ? "\\)" : "\\]" });
    else if (all.startsWith("$")) {
      if (closes() === all) open.pop();
      else if (all === "$$" && closes() === "$") {
        // One formula ends and the next begins.
      } else open.push({ is: "maths", close: all });
    } else if (closes() === all) open.pop();
  }
  return now();
}
