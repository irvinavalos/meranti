import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { type Completion as Found, api } from "../api";
import { partnerOf, tagAt } from "./environment";
import { docText } from "./setup";
import { insertSnippet, preview, snippetsFor } from "./snippets";
import { whereAt } from "./where";

/** Everyday commands, offered before texlab's thousands of obscure ones. */
const COMMON = (
  "begin end item section subsection subsubsection chapter paragraph label ref eqref pageref cite citep citet textbf " +
  "textit texttt emph underline footnote caption includegraphics centering input include usepackage newcommand " +
  "renewcommand documentclass title author date maketitle tableofcontents frac sqrt sum int left right alpha beta " +
  "gamma delta epsilon theta lambda sigma omega mathbb mathcal mathrm text hspace vspace url href"
).split(" ");

// A lone or doubled backslash is a line break, not the start of a command.
const COMMAND = /(?<!\\)(?:\\\\)*\\([A-Za-z@]+)$/;
const ARGUMENT = /\\[A-Za-z@]+\*?(?:\[[^\]]*\])*\{[^{}]*$/;
const WORD = /(?<![\\\w])[A-Za-z]\w*$/;
const BIB_ENTRY = /^\s*@\w*$/;

/** Whether typing at the end of `before` should bring up suggestions unasked. */
export function wantsCompletion(before: string, bib: boolean): boolean {
  return COMMAND.test(before) || ARGUMENT.test(before) || (bib && BIB_ENTRY.test(before));
}

/** Suggestions in order: everyday commands first, then as texlab ranked them. */
export function rank(before: string, found: readonly Found[]): Found[] {
  const typed = COMMAND.exec(before)?.[1];
  if (!typed) return [...found];
  const known = new Map(found.map((f) => [f.label, f]));
  const from = before.length - typed.length;
  const common = COMMON.filter((c) => c.startsWith(typed)).map(
    (c) => known.get(c) ?? { label: c, detail: null, insert: c, from },
  );
  return [...common, ...found.filter((f) => !common.some((c) => c.label === f.label))];
}

/** Whether `\begin{name}` just completed still needs its `\end`. */
export function needsEnd(text: string): boolean {
  const count = (word: string) => text.split(`\\${word}{`).length - 1;
  return count("begin") > count("end");
}

function applyEnvironment(name: string) {
  return (view: EditorView, _: Completion, from: number, to: number) => {
    const { doc } = view.state;
    const line = doc.lineAt(to);
    const rest = doc.sliceString(to, line.to);
    const tag = tagAt(doc, from);
    const end = tag && partnerOf(doc, tag);
    if (tag && end) {
      const changes = [tag, end].map((t) => ({ from: t.from, to: t.to, insert: name }));
      view.dispatch({ changes, selection: { anchor: from + name.length }, userEvent: "input.complete" });
      return;
    }
    if (!/^\}?\s*$/.test(rest) || !needsEnd(docText(view.state))) {
      view.dispatch({ changes: { from, to, insert: name }, selection: { anchor: from + name.length }, userEvent: "input.complete" });
      return;
    }
    const indent = /^\s*/.exec(line.text)![0];
    const body = `${name}}\n${indent}  `;
    const insert = view.state.toText(`${body}\n${indent}\\end{${name}}`);
    view.dispatch({
      changes: { from, to: line.to, insert },
      selection: { anchor: from + view.state.toText(body).length },
      userEvent: "input.complete",
      scrollIntoView: true,
    });
  };
}

function toOption(f: Found, environment: boolean): Completion {
  return {
    label: f.label,
    detail: f.detail ?? undefined,
    apply: environment ? applyEnvironment(f.insert) : f.insert,
  };
}

export function completeFrom(path: string) {
  const bib = /\.bib$/i.test(path);
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const state: EditorState = context.state;
    const line = state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    if (!context.explicit && !wantsCompletion(before, bib)) return null;
    const word = context.explicit && !bib && !ARGUMENT.test(before) && WORD.exec(before)?.[0];
    const snippets = word ? snippetsFor(word) : [];
    if (word && snippets.length > 0 && whereAt(docText(state), context.pos) !== "other") {
      return {
        from: context.pos - word.length,
        filter: false,
        options: snippets.map((s) => ({ label: s.name, detail: preview(s.text), apply: (view, _, from, to) => void insertSnippet(s, { from, to })(view) })),
      };
    }
    let found: Found[] = [];
    try {
      found = await api.complete(path, docText(state), line.number - 1, before.length);
    } catch (e) {
      console.error(e); // Never interrupt typing; common commands still work.
    }
    if (context.aborted) return null;
    const options = rank(before, found);
    if (options.length === 0) return null;
    const from = options[0].from;
    const typed = before.slice(from);
    // Nothing left to complete, and Enter should make a new line.
    if (options.length === 1 && options[0].insert === typed) return null;
    const environment = /\\begin\{[^{}]*$/.test(before);
    return {
      from: line.from + from,
      // texlab has already matched and ranked, using titles and authors too.
      filter: false,
      options: options.filter((o) => o.from === from).map((o) => toOption(o, environment)),
    };
  };
}
