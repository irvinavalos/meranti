// Enter in a list: the next \item, or the end of the list after an empty one.
import type { Command } from "@codemirror/view";
import { whereAt } from "./where";

const LIST = /^(?:enumerate|itemize|description|compactenum|compactitem)\*?$/;

/** The environment that `text` ends in. */
function environmentAt(text: string): string | null {
  const open: string[] = [];
  for (const [, edge, name] of text.replace(/(^|[^\\])%.*/g, "$1").matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)) {
    if (edge === "begin") open.push(name);
    else if (open.includes(name)) open.length = open.lastIndexOf(name);
  }
  return open.at(-1) ?? null;
}

const depth = (text: string) => [...text.replace(/\\[^]/g, "")].reduce((n, c) => n + (c === "{" ? 1 : c === "}" ? -1 : 0), 0);

/** What Enter does at the end of `before`: text for a new line, null to end the list, or undefined for the usual. */
export function afterItem(before: string): { insert: string; back: number } | null | undefined {
  const line = before.slice(before.lastIndexOf("\n") + 1);
  const item = /^([ \t]*)\\item(?![A-Za-z])[ \t]*(?:\[[^\]]*\])?(.*)$/.exec(line);
  if (!item) return undefined;
  const list = environmentAt(before);
  if (!list || !LIST.test(list)) return undefined;
  if (!item[2].trim()) return null;
  if (depth(line) !== 0 || whereAt(before, before.length) !== "prose") return undefined;
  return list.startsWith("description") ? { insert: `${item[1]}\\item[]`, back: 1 } : { insert: `${item[1]}\\item `, back: 0 };
}

export const nextItem: Command = (view) => {
  const { state } = view;
  const { main, ranges } = state.selection;
  const line = state.doc.lineAt(main.head);
  if (!main.empty || ranges.length > 1 || state.sliceDoc(main.head, line.to).trim()) return false;
  const next = afterItem(state.doc.sliceString(0, main.head, "\n"));
  if (next === undefined) return false;
  if (next === null) {
    const end = line.number < state.doc.lines ? state.doc.line(line.number + 1) : null;
    if (end && /^[ \t]*\\end\s*\{[^{}]*\}[ \t]*$/.test(end.text)) {
      // Out of the list, onto a line that is free or a new one.
      const after = end.number < state.doc.lines ? state.doc.line(end.number + 1) : null;
      const free = after && !after.text.trim() ? after : null;
      const space = /^[ \t]*/.exec(end.text)![0];
      const changes = [{ from: line.from, to: end.from, insert: state.toText("") }];
      if (!free) changes.push({ from: end.to, to: end.to, insert: state.toText(state.lineBreak + space) });
      const anchor = (free ? free.to : end.to + 1 + space.length) - (end.from - line.from);
      view.dispatch({ changes, selection: { anchor }, userEvent: "input", scrollIntoView: true });
      return true;
    }
    const indent = /^[ \t]*/.exec(line.text)![0].length;
    view.dispatch({ changes: { from: line.from + indent, to: line.to }, userEvent: "delete", scrollIntoView: true });
  } else if (line.number < state.doc.lines && /^[ \t]*\\item[ \t]*(?:\[\])?[ \t]*$/.test(state.doc.line(line.number + 1).text)) {
    // One is waiting already, such as from a snippet.
    const { to, text } = state.doc.line(line.number + 1);
    view.dispatch({ selection: { anchor: text.trimEnd().endsWith("[]") ? to - (text.length - text.lastIndexOf("]")) : to }, scrollIntoView: true });
  } else {
    // Spaces at the end of the line would stay behind.
    const at = main.head + 1 + next.insert.length - next.back;
    view.dispatch({ changes: { from: main.head, to: line.to, insert: state.toText(state.lineBreak + next.insert) }, selection: { anchor: at }, userEvent: "input", scrollIntoView: true });
  }
  return true;
};
