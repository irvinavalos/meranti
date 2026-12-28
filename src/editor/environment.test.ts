import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { linkedNames, partnerOf, tagAt } from "./environment";

const TEXT = "\\begin{a} % \\end{a}\n\\begin{a}x\\end{a} \\\\\\begin{b}\\end{b}\n\\end{a}";
const start = (doc: string) => EditorState.create({ doc, extensions: linkedNames });

it("finds what belongs together", () => {
  const { doc } = start(TEXT);
  const first = tagAt(doc, 8)!;
  const last = partnerOf(doc, first)!;
  expect(last.to).toBe(TEXT.length - 1);
  expect(partnerOf(doc, last)).toEqual(first);
  expect(tagAt(doc, 3)).toBeNull();
  const { doc: odd } = start("\\begin{a}\\end{b}");
  expect(partnerOf(odd, tagAt(odd, 7)!)).toBeNull();
});

it("changes both names, and takes it back as one", () => {
  const state = start("\\begin{align}x\\end{align}");
  const typed = state.update({ changes: { from: 12, insert: "*" }, selection: { anchor: 13 }, userEvent: "input.type" });
  expect(typed.state.doc.toString()).toBe("\\begin{align*}x\\end{align*}");
  expect(typed.state.selection.main.head).toBe(13);
  const end = state.update({ changes: { from: 19, to: 24, insert: "b" }, selection: { anchor: 20 }, userEvent: "input.type" });
  expect(end.state.doc.toString()).toBe("\\begin{b}x\\end{b}");
  expect(end.state.selection.main.head).toBe(16);
  const undone = state.update({ changes: { from: 7, to: 8 }, userEvent: "undo" });
  expect(undone.state.doc.toString()).toBe("\\begin{lign}x\\end{align}");
  const more = state.update({ changes: { from: 12, insert: "}\n" }, userEvent: "input.paste" });
  expect(more.state.doc.toString()).toBe("\\begin{align}\n}x\\end{align}");
});
