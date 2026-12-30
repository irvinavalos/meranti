// Finds the words of a LaTeX file that are text to be read, for checking their spelling and counting them.

export interface Word {
  from: number;
  to: number;
  text: string;
}

/** Commands whose arguments aren't prose, all of them. */
const NO_PROSE = new RegExp(
  "^(" +
    [
      "[A-Za-z]*(ref|refrange|cite[A-Za-z]*|label)", "nocite", "bibitem", "input", "include", "includeonly", "subfile", "import", "subimport",
      "includegraphics", "includepdf", "graphicspath", "addbibresource", "bibliography", "bibliographystyle", "usepackage", "RequirePackage",
      "documentclass", "LoadClass", "PassOptionsTo[A-Za-z]*", "usetikzlibrary", "tikz", "tikzset", "pgfplotsset", "hypersetup", "geometry",
      "(re)?newcommand", "providecommand", "DeclareMathOperator", "(New|Renew|Provide|Declare)[A-Za-z]*", "(re)?newenvironment", "newtheorem", "newcounter",
      "setcounter", "addtocounter", "stepcounter", "refstepcounter", "value", "arabic", "roman", "Roman", "alph", "Alph", "numberwithin",
      "newlength", "setlength", "addtolength", "settowidth", "[hv]space", "[hv]skip", "rule", "vphantom", "hphantom", "phantom",
      "color", "definecolor", "colorlet", "pagecolor", "rowcolor", "cellcolor", "columncolor", "cline", "cmidrule", "lstset", "lstinputlisting", "inputminted", "setminted", "usemintedstyle",
      "url", "path", "nolinkurl", "email", "doi", "num", "si", "SI", "qty", "unit", "ang", "SIrange", "qtyrange", "ce", "ensuremath",
      "ac[A-Za-z]*", "[Gg]ls[A-Za-z]*", "newacronym", "newglossaryentry", "glossarystyle", "index", "foreignlanguage", "selectlanguage", "setmainlanguage", "setotherlanguage",
      "pagestyle", "thispagestyle", "pagenumbering", "fontsize", "fontfamily", "fontseries", "fontshape", "usefont", "setmainfont", "setsansfont", "setmonofont",
      "usetheme", "usecolortheme", "usefonttheme", "setbeamer[A-Za-z]*", "theoremstyle", "captionsetup", "setlist", "input@path", "write", "typeout", "special", "csname", "vspace", "enlargethispage", "linespread", "date",
    ].join("|") +
    ")$",
);

/** How many arguments come before the prose. */
const BEFORE_PROSE: Record<string, number> = {
  href: 1, textcolor: 1, colorbox: 1, fcolorbox: 2, parbox: 1, resizebox: 2, scalebox: 1, raisebox: 1, rotatebox: 1, makebox: 0, multicolumn: 2,
  multirow: 2, hyperref: 0, addcontentsline: 2, addtocontents: 1, markboth: 0, texorpdfstring: 0, hyperlink: 1, hypertarget: 1, setcaptiontype: 1, adjustbox: 1, captionof: 1,
};
/** Commands with prose in square brackets too. */
const PROSE_OPTION = /^(item|part|chapter|(sub){0,2}section|(sub)?paragraph|caption|footnotetext)$/;

const MATHS = /^(equation|align|alignat|flalign|gather|multline|eqnarray|math|displaymath|dmath|IEEEeqnarray|subequations)\*?$/;
/** Environments that aren't prose for other reasons. */
const CODE = /^(verbatim|Verbatim|BVerbatim|LVerbatim|alltt|lstlisting|minted|comment|filecontents|tikzpicture|tikzcd|pgfpicture|circuitikz|axis|luacode|pycode)\*?$/;
/** Arguments of an environment before its text. */
const ENV_ARGUMENTS: Record<string, number> = {
  tabular: 1, "tabular*": 2, tabularx: 2, tabulary: 2, longtable: 1, xltabular: 2, tblr: 1, longtblr: 1, minipage: 1, multicols: 1, "multicols*": 1, wrapfigure: 2, wraptable: 2, adjustbox: 1,
  thebibliography: 1, subfigure: 1, subtable: 1, spacing: 1, otherlanguage: 0,
};

/** Commands for accents and hyphens, which belong to the word around them. */
const IN_WORD = /^\\(?:["'`^~=.]|[bcdHkruv](?=\s*\{)|-|(?:ss|o|O|l|L|ae|AE|oe|OE|aa|AA|i|j)(?![A-Za-z]))/;
const WORD = /[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}]|['’-](?=[\p{L}]))*/uy;
/** On the web, of mail, or of a file. */
const ADDRESS = /[\w./-]*\w\.(?:tex|bib|sty|cls|pdf|png|jpe?g|svg|csv|tsv|txt|dat|json|toml|py|ipynb|jl|cpp|html|zip)(?![\w-])|(?:https?:\/\/|www\.)[^\s{}]+|[\w.+-]+@[\w-]+\.[\w.]+/y;
const LETTER = /\p{L}/u;

const endOf = (text: string, what: string, from: number) => {
  const at = text.indexOf(what, from);
  return at < 0 ? text.length : at + what.length;
};

/** Past the bracket that closes the one at `at`; the end of the line if it is never closed. */
function past(text: string, at: number): number {
  const [open, close] = text[at] === "{" ? ["{", "}"] : ["[", "]"];
  let depth = 0;
  let braces = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "%") i = endOf(text, "\n", i) - 1;
    else if (open === "[" && c === "{") braces++;
    else if (open === "[" && c === "}") {
      if (--braces < 0) break;
    } else if (c === open && !braces) depth++;
    else if (c === close && !braces && --depth === 0) return i + 1;
  }
  return Math.max(at + 1, endOf(text, "\n", at) - 1);
}

/** Where the next argument starts, if it is of this kind: a space or a line break may come first, but no blank line. */
function argument(text: string, at: number, open: "{" | "["): number {
  let i = at;
  for (let breaks = 0; /\s/.test(text[i] ?? ""); i++) if (text[i] === "\n" && ++breaks > 1) return -1;
  return text[i] === open ? i : -1;
}

/** Past the options and up to `most` arguments after a command. */
function pastArguments(text: string, at: number, most: number): number {
  for (let n = 0; ; ) {
    const option = argument(text, at, "[");
    if (option >= 0) {
      at = past(text, option);
      continue;
    }
    const next = n < most ? argument(text, at, "{") : -1;
    if (next < 0) return at;
    at = past(text, next);
    n++;
  }
}

/** Up to and with `close`, but not beyond a blank line, where TeX would stop too. */
function pastMaths(text: string, at: number, close: string): number {
  for (let i = at; i < text.length; i++) {
    if (text.startsWith(close, i)) return i + close.length;
    if (text[i] === "\\") i++;
    else if (text[i] === "\n" && /^\n[ \t\r]*\n/.test(text.slice(i, i + 80))) return i;
  }
  return text.length;
}

function scan(text: string, from: number, end: number, found: Word[]) {
  let i = from;
  /** Whether the letters before `i` are part of a word that can't be judged. */
  let odd = false;
  /** Where the second part of a word such as {un}likely starts. */
  let second = -1;
  while (i < end) {
    const c = text[i];
    if (c === "%") {
      i = endOf(text, "\n", i);
      odd = false;
    } else if (c === "$") {
      const mark = text[i + 1] === "$" ? "$$" : "$";
      i = pastMaths(text, i + mark.length, mark);
      odd = true; // As in $n$th.
    } else if (c === "\\") {
      const accent = IN_WORD.exec(text.slice(i, i + 24));
      if (accent) {
        const last = found.at(-1);
        if (last?.to === i) found.pop();
        i += accent[0].length;
        if (text[i] === "{") i = past(text, i);
        odd = true;
        continue;
      }
      const name = /^[A-Za-z@]+/.exec(text.slice(i + 1, i + 60))?.[0] ?? "";
      if (!name) {
        const maths = { "(": "\\)", "[": "\\]" }[text[i + 1]];
        i = maths ? pastMaths(text, i + 2, maths) : i + 2;
        odd = false;
        continue;
      }
      i += 1 + name.length;
      if (text[i] === "*") i++;
      odd = false;
      if (name === "verb" || name === "lstinline" || name === "mintinline") {
        if (name !== "verb") i = pastArguments(text, i, name === "mintinline" ? 1 : 0);
        const line = endOf(text, "\n", i);
        i = text[i] === "{" ? past(text, i) : Math.min(endOf(text, text[i], i + 1), line);
      } else if (name === "begin" || name === "end") {
        const open = argument(text, i, "{");
        if (open < 0) continue;
        i = past(text, open);
        const env = text.slice(open + 1, i - 1);
        if (name === "end") continue;
        if (MATHS.test(env) || CODE.test(env)) i = endOf(text, `\\end{${env}}`, i);
        else i = pastArguments(text, i, ENV_ARGUMENTS[env] ?? 0);
      } else if (/^[gex]?def$/.test(name)) {
        const body = text.indexOf("{", i);
        i = body < 0 ? end : past(text, body);
      } else if (Object.hasOwn(BEFORE_PROSE, name)) i = pastArguments(text, i, BEFORE_PROSE[name]);
      else if (NO_PROSE.test(name)) i = pastArguments(text, i, 9);
      else if (!PROSE_OPTION.test(name)) i = pastArguments(text, i, 0);
    } else {
      ADDRESS.lastIndex = WORD.lastIndex = i;
      const address = ADDRESS.exec(text);
      const word = address ? null : WORD.exec(text);
      if (address) i += address[0].length;
      else if (word) {
        const to = i + word[0].length;
        const joined = /[{}]/.test(text[to] ?? "") && LETTER.test(text[to + 1] ?? "");
        if (joined) second = to + 1;
        if (!odd && !joined && i !== second) found.push({ from: i, to, text: word[0] });
        i = to;
      } else {
        i++;
        odd = false;
        continue;
      }
      odd = false;
    }
  }
}

/** Every word of the text, but not commands, maths, code, comments, keys and the preamble. */
export function proseWords(text: string): Word[] {
  const found: Word[] = [];
  const begin = /^[^%\n]*\\begin\s*\{document\}/m.exec(text);
  let from = 0;
  if (begin && /^\s*\\documentclass/m.test(text)) {
    from = begin.index + begin[0].length;
    for (const m of text.slice(0, begin.index).matchAll(/^[^%\n]*?\\(?:sub)?title\s*(?:\[[^\]]*\]\s*)?(?=\{)/gm)) {
      const open = m.index + m[0].length;
      scan(text, open, past(text, open), found);
    }
  }
  const finish = text.indexOf("\\end{document}", from);
  scan(text, from, finish < 0 ? text.length : finish, found);
  return found;
}

/** Not for names of things, acronyms, and what has digits in it. */
export const isOrdinary = (word: string) => word.length > 1 && !/\p{N}/u.test(word) && !/\p{L}\p{Lu}/u.test(word);
