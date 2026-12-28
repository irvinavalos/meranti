// The user's own snippets, and putting commands and environments around text.
import { nextSnippetField, snippet } from "@codemirror/autocomplete";
import { EditorSelection, type EditorState } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { whereAt, type Where } from "./where";

export interface Snippet {
  /** Typed before Tab. */
  name: string;
  /** With places to fill in as ${1} or ${1:text}, and ${0} for the end. */
  text: string;
  /** Belongs in a formula. Not kept, but found out for those of Underleaf. */
  maths?: boolean;
  /** Its name is also a word, which in prose is meant as that. */
  word?: boolean;
}

const isSnippet = (v: unknown): v is Snippet =>
  typeof v === "object" && v !== null && typeof (v as Snippet).name === "string" && typeof (v as Snippet).text === "string";
export const isSnippets = (v: unknown): v is Snippet[] => Array.isArray(v) && v.every(isSnippet);

/** Whether Tab could tell it from the text around it. */
export const isUsable = ({ name, text }: Snippet) => /^\S+$/.test(name) && text !== "";

let own: Snippet[] = [];
export const setSnippets = (all: Snippet[]) => void (own = all.filter(isUsable));

const escaped = (text: string) => text.replace(/\\([{}])/g, "\\\\$1").replace(/([#$])\{/g, "$1\\{");

/** As CodeMirror wants it, where every ${…} and \{ means something, not only those with a number. */
export function template(text: string): string {
  let out = "";
  let at = 0;
  for (const m of text.matchAll(/\$\{\d(?::[^{}\n]*)?\}/g)) {
    out += escaped(text.slice(at, m.index));
    at = m.index + m[0].length;
    // With nothing in between, the backslash would be taken for that of a \{.
    if (!m[0].includes(":") && /(^|[^\\])\\$/.test(out) && /[{}]/.test(text[at] ?? "")) out += "\\";
    out += m[0];
  }
  return out + escaped(text.slice(at));
}

/** The one whose name ends `before`, and isn't only the end of a longer word. */
export function snippetBefore(before: string, all: readonly Snippet[]): Snippet | null {
  const fits = all.filter(({ name }) => {
    if (!before.endsWith(name)) return false;
    const ahead = before.slice(0, -name.length);
    return !/[\p{L}\p{N}\\]$/u.test(ahead) || !/^[\p{L}\p{N}]/u.test(name);
  });
  return fits.sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

let inserted: (which: Snippet) => void = () => {};
/** `run` hears of every snippet the user puts in. */
export const whenInserted = (run: typeof inserted) => void (inserted = run);

/** With dollar signs around it, and one more place at the end of the formula to go on from. */
export function asFormula(text: string): string {
  const last = Math.max(0, ...[...text.matchAll(/\$\{(\d)/g)].map((m) => Number(m[1])));
  const end = "${" + (last + 1) + "}";
  return "$" + (text.includes("${0}") ? text.replace("${0}", () => end) : text + end) + "$${0}";
}

const atCursor = (view: EditorView): Snippet | null => {
  const { main, ranges } = view.state.selection;
  if (!main.empty || ranges.length > 1 || own.length === 0) return null;
  const line = view.state.doc.lineAt(main.head);
  return snippetBefore(line.text.slice(0, main.head - line.from), own);
};

const put = (view: EditorView, which: Snippet, text: string, from: number, to: number) => {
  if (/\$\{\d/.test(text)) snippet(template(text))(view, null, from, to);
  // Like typing it, which leaves the places of a snippet around it.
  else {
    const insert = view.state.toText(text.replaceAll("\n", view.state.lineBreak));
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.snippet", scrollIntoView: true });
  }
  inserted(which);
  return true;
};

/** Where Tab would go in the snippet that is being filled in. */
function nextPlace(state: EditorState): number | null {
  let to: number | null = null;
  nextSnippetField({ state, dispatch: (tr) => void (to = tr.newSelection.main.from) });
  return to;
}

/** What Tab puts in for a name, or null if it should go to the next place instead. */
export function expansion(which: Snippet, where: Where, place: "none" | "word" | "text"): string | null {
  const symbol = !/\$\{\d/.test(which.text);
  // One with places of its own would end the snippet around it. That is fine once a whole text was written there.
  const fits = place !== "word" || symbol;
  if (!which.maths || where === "maths") return fits ? which.text : null;
  if (where === "other" || which.word) return null;
  if (place !== "word") return asFormula(which.text);
  return symbol ? `$${which.text.trim()}$` : null;
}

/** For Tab, before it goes to the next place of a snippet. */
export const expandSnippet: Command = (view) => {
  const found = atCursor(view);
  if (!found) return false;
  const { state } = view;
  const { head } = state.selection.main;
  const next = nextPlace(state);
  // A place whose next is on another line is for text of any length, such as a proof.
  const place = next === null ? "none" : state.doc.lineAt(head).number === state.doc.lineAt(next).number ? "word" : "text";
  const text = expansion(found, whereAt(state.doc.toString(), head), place);
  return text !== null && put(view, found, text, head - found.name.length, head);
};

/** Its text on one line, as far as it says something. */
export function preview(text: string): string {
  const plain = text.replace(/\$\{\d(?::([^{}]*))?\}/g, "$1").replace(/\s+/g, " ").trim();
  return plain.length > 40 ? `${plain.slice(0, 39)}…` : plain;
}

/** Those whose name starts with a word, and then those that put in a command that does. */
export function snippetsFor(word: string): Snippet[] {
  const named = own.filter((s) => s.name.startsWith(word));
  return [...named, ...own.filter((s) => !named.includes(s) && word.length > 1 && s.text.includes(`\\${word}`))];
}

export const insertSnippet = (which: Snippet, at?: { from: number; to: number }): Command => (view) => {
  const { from, to } = at ?? view.state.selection.main;
  const formula = which.maths && whereAt(view.state.doc.toString(), from) === "prose";
  return put(view, which, formula ? asFormula(which.text) : which.text, from, to);
};

/** Puts a command around what is selected, or takes it away if it is already there. */
export const wrapIn = (command: string): Command => (view) => {
  const open = `\\${command}{`;
  const { state } = view;
  view.dispatch(
    state.changeByRange(({ from, to }) => {
      if (state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + 1) === "}") {
        return { changes: [{ from: from - open.length, to: from }, { from: to, to: to + 1 }], range: EditorSelection.range(from - open.length, to - open.length) };
      }
      return { changes: [{ from, insert: open }, { from: to, insert: "}" }], range: EditorSelection.range(from + open.length, to + open.length) };
    }),
    { userEvent: "input.wrap", scrollIntoView: true },
  );
  return true;
};

/** Any command around what is selected; its name is typed next. */
export const wrapInCommand: Command = (view) => {
  const { from, to } = view.state.selection.main;
  snippet(`\\\${1:command}{${escaped(view.state.sliceDoc(from, to))}}\${0}`)(view, null, from, to);
  return true;
};

/** Any environment around the selected lines; its name is typed next, in both places. */
export const wrapInEnvironment: Command = (view) => {
  const { doc, selection } = view.state;
  const first = doc.lineAt(selection.main.from);
  let last = doc.lineAt(selection.main.to);
  // A selection of whole lines ends at the start of the next one.
  if (last.number > first.number && selection.main.to === last.from) last = doc.line(last.number - 1);
  const indent = /^[ \t]*/.exec(first.text)![0];
  const lines = doc.sliceString(first.from, last.to, "\n").split("\n");
  const body = lines.map((l) => "\t" + escaped(l.startsWith(indent) ? l.slice(indent.length) : l.trimStart()));
  snippet(["\\begin{${1:name}}", ...body, "\\end{${1:name}}${0}"].join("\n"))(view, null, first.from + indent.length, last.to);
  return true;
};
