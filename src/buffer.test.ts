import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { isChanged, makeBuffer, replaceText, setSaved } from "./buffer";
import { docText, lineSeparatorOf } from "./editor/setup";

const open = (text: string) =>
  EditorState.create({ doc: text, extensions: EditorState.lineSeparator.of(lineSeparatorOf(text)) });

test("agrees with comparing the whole text", () => {
  for (const text of ["", "a", "a\nb\n", "a\r\nb\r\n", "a\r\nb\nc"]) {
    const state = open(text);
    const buffer = makeBuffer(state, text);
    const typed = state.update({ changes: { from: 0, insert: "x" } }).state;
    const back = typed.update({ changes: { from: 0, to: 1 } }).state;
    for (const s of [state, typed, back]) expect(isChanged(s, buffer), JSON.stringify(text)).toBe(docText(s) !== text);
  }
});

test("a save counts for the text that was written, not for what was typed meanwhile", () => {
  const written = open("one");
  const now = written.update({ changes: { from: 3, insert: "!" } }).state;
  const buffer = makeBuffer(now, "old");
  setSaved(buffer, "one", written);
  expect(isChanged(now, buffer)).toBe(true);
  expect(isChanged(written, buffer)).toBe(false);
});

test("puts other text in place, as one change", () => {
  for (const [from, to] of [["", "a"], ["a\r\nb\r\n", "a\r\nxx\r\nb\r\n"], ["aaa", "aa"], ["same", "same"], ["a😀b", "a😁b"]]) {
    expect(docText(replaceText(open(from), to))).toBe(to);
  }
});
