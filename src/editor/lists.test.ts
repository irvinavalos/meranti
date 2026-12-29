import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import { afterItem, nextItem } from "./lists";

const list = (name: string, ...lines: string[]) => [`\\begin{${name}}`, ...lines].join("\n");

it("starts the next item of the innermost list", () => {
  expect(afterItem(list("enumerate", "  \\item one"))).toEqual({ insert: "  \\item ", back: 0 });
  expect(afterItem(list("enumerate", "\\item[(b)] $x$"))).toEqual({ insert: "\\item ", back: 0 });
  expect(afterItem(list("enumerate", "\\item a", list("description", "\t\\item[x] y")))).toEqual({ insert: "\t\\item[]", back: 1 });
  expect(afterItem(list("description", "\\item a", list("itemize", "\\item b", "\\end{itemize}", "\\item c")))).toEqual({ insert: "\\item[]", back: 1 });
});

it("ends the list after an empty item", () => {
  expect(afterItem(list("enumerate", "\\item one", "  \\item "))).toBeNull();
  expect(afterItem(list("description", "\\item[]"))).toBeNull();
});

it("leaves Enter alone elsewhere", () => {
  for (const text of ["\\item one", list("enumerate", "one"), list("enumerate", "\\itemsep 1pt"), list("enumerate", "\\item $x"), list("enumerate", "\\item \\emph{a"), list("enumerate", "\\item a % b"), list("enumerate", "\\item a", "more"), list("enumerate", list("align", "\\item x")), list("enumerate", "\\item a \\begin{align*}")])
    expect([text, afterItem(text)]).toEqual([text, undefined]);
});

it("keeps the line endings of the file, and only acts at the end of a line", () => {
  const run = (doc: string, at: number) => {
    let state = EditorState.create({ doc, selection: { anchor: at }, extensions: EditorState.lineSeparator.of("\r\n") });
    const done = nextItem({ get state() { return state; }, dispatch: (tr: Parameters<EditorState["update"]>[0]) => void (state = state.update(tr).state) } as unknown as EditorView);
    return done && [state.sliceDoc(), state.selection.main.head];
  };
  const doc = "\\begin{enumerate}\r\n\\item one\r\n\\end{enumerate}";
  expect(run(doc, 27)).toEqual(["\\begin{enumerate}\r\n\\item one\r\n\\item \r\n\\end{enumerate}", 34]);
  expect(run(doc, 25)).toBe(false);
  // Below the list, on a new line or one that is free.
  const [list, below] = ["\\begin{itemize}\r\n\\item a\r\n", "\\end{itemize}\r\n"];
  expect(run(`${list}\\item \r\n${below}More`, 30)).toEqual([`${list}${below}\r\nMore`, 38]);
  expect(run(`${list}\\item \r\n${below}\r\nMore`, 30)).toEqual([`${list}${below}\r\nMore`, 38]);
  // Goes to an empty item that is there already.
  const waiting = "\\begin{enumerate}\r\n\\item one\r\n\\item \r\n\\end{enumerate}";
  expect(run(waiting, 27)).toEqual([waiting, 34]);
});
