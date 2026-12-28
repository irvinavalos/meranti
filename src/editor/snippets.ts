// The user's own snippets, and putting commands and environments around text.
import { snippet } from "@codemirror/autocomplete";
import { EditorSelection } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

export interface Snippet {
  /** Typed before Tab. */
  name: string;
  /** With places to fill in as ${1} or ${1:text}, and ${0} for the end. */
  text: string;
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

const atCursor = (view: EditorView): Snippet | null => {
  const { main, ranges } = view.state.selection;
  if (!main.empty || ranges.length > 1 || own.length === 0) return null;
  const line = view.state.doc.lineAt(main.head);
  return snippetBefore(line.text.slice(0, main.head - line.from), own);
};

const put = (view: EditorView, which: Snippet, from: number, to: number) => {
  if (/\$\{\d/.test(which.text)) snippet(template(which.text))(view, null, from, to);
  // Like typing it, which leaves the places of a snippet around it.
  else view.dispatch({ changes: { from, to, insert: view.state.toText(which.text) }, selection: { anchor: from + view.state.toText(which.text).length }, userEvent: "input.snippet", scrollIntoView: true });
  inserted(which);
  return true;
};

export const expandSnippet: Command = (view) => {
  const found = atCursor(view);
  const { head } = view.state.selection.main;
  return !!found && put(view, found, head - found.name.length, head);
};

/** Only those without places to fill in, such as symbols: they also work in the places of another one. */
export const expandSymbol: Command = (view) => {
  const found = atCursor(view);
  return !!found && !/\$\{\d/.test(found.text) && expandSnippet(view);
};

export const insertSnippet = (which: Snippet): Command => (view) => {
  const { from, to } = view.state.selection.main;
  return put(view, which, from, to);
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
