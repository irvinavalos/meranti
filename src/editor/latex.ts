// The LaTeX tokenizer of CodeMirror, told apart more finely: headings, environments, references and maths.
import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { Tag, tags as t } from "@lezer/highlight";

export const latexTags = {
  /** Commands that give the document its shape, such as \section and \begin. */
  structure: Tag.define(),
  heading: Tag.define(),
  environment: Tag.define(),
  /** Labels, citation keys and paths of files. */
  reference: Tag.define(),
  maths: Tag.define(),
};
type Kind = "heading" | "environment" | "reference";

const HEADING = /^\\(part|chapter|(sub){0,2}section|(sub)?paragraph|title)$/;
const SHAPE = /^\\(documentclass|usepackage|RequirePackage|LoadClass|appendix|maketitle|tableofcontents|bibliography|printbibliography)$/;
const REFERENCE = /^\\([A-Za-z]*(ref|refrange|cite[A-Za-z]*)|label|bibitem|input|include|subfile|includegraphics|addbibresource|bibliography)$/;
const MATHS = /^(equation|align|alignat|flalign|gather|multline|eqnarray|math|displaymath|dmath)$/;

interface State {
  inner: unknown;
  /** What the argument of the last command is. */
  kind: Kind | null;
  /** How many brackets of it are open. */
  depth: number;
  edge: "begin" | "end" | null;
  /** Inside an environment that is all maths. */
  maths: boolean;
}

const base = stex as StreamParser<unknown>;

export const latexParser: StreamParser<State> = {
  ...base,
  name: "latex",
  // Not the quotes: they are closed by '' in LaTeX, and a prime is no quote at all.
  languageData: { ...base.languageData, closeBrackets: { brackets: ["(", "[", "{"] } },
  startState: (unit) => ({ inner: base.startState!(unit), kind: null, depth: 0, edge: null, maths: false }),
  copyState: (s) => ({ ...s, inner: base.copyState!(s.inner) }),
  blankLine(s, unit) {
    base.blankLine!(s.inner, unit);
    s.kind = null;
    s.depth = 0;
  },
  token(stream, s) {
    const style = base.token(stream, s.inner);
    const text = stream.current();
    if (style === "comment" || !text.trim()) return style;

    if (style === "tag" && /^\\[A-Za-z@]/.test(text)) {
      if (s.depth > 0) return style; // Inside the argument of another.
      const edge = /^\\(begin|end)$/.exec(text)?.[1] as State["edge"];
      s.edge = edge ?? null;
      s.kind = edge ? "environment" : HEADING.test(text) ? "heading" : REFERENCE.test(text) ? "reference" : null;
      return edge || s.kind === "heading" || SHAPE.test(text) ? "structure" : style;
    }
    if (s.kind) {
      if (/^[[{]$/.test(text)) {
        s.depth++;
        return style;
      }
      if (/^[\]}]$/.test(text)) {
        s.depth = Math.max(0, s.depth - 1);
        // Options in square brackets come before the argument.
        if (s.depth === 0 && text === "}") s.kind = null;
        return style;
      }
      if (s.depth > 0) {
        if (s.edge && MATHS.test(text)) s.maths = s.edge === "begin";
        return style === "tag" || style === "keyword" ? style : s.kind;
      }
      if (text !== "*") s.kind = null;
    }
    if (style === "keyword") return "maths"; // The dollar signs and the like.
    if (s.maths && style === "atom") return "maths"; // Numbers.
    if (s.maths && !style) {
      if (/^[\p{L}\d_]/u.test(text)) return "maths";
      // A sign or space comes together with the word after it; that is read again on its own.
      if (text.length > 1) stream.backUp(text.length - 1);
    }
    return style;
  },
  tokenTable: { ...latexTags, variableName: t.variableName },
};

export const latex = StreamLanguage.define(latexParser);
