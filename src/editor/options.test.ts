import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { guidesIn, readOptions, relativeNumber, tidy } from "./options";

it("keeps what is still a choice and fills in the rest", () => {
  const read = readOptions({ numbers: "relative", ruler: 81, wrap: false, gone: 1 });
  expect(read).toMatchObject({ numbers: "relative", ruler: 0, wrap: false, indent: "2" });
  expect(read).not.toHaveProperty("gone");
});

it("counts lines from the cursor, and gives its own line's number", () => {
  const state = EditorState.create({ doc: "a\nb\nc\nd", selection: { anchor: 4 } });
  expect([1, 2, 3, 4].map((n) => relativeNumber(n, state))).toEqual(["2", "1", "3", "1"]);
});

it("counts the steps of indentation", () => {
  expect(["x", "  x", "    x", "   x", "\tx", "    "].map((t) => guidesIn(t, 2, 4))).toEqual([0, 1, 2, 2, 2, 0]);
});

const tidied = (doc: string, o: Partial<Parameters<typeof tidy>[1]>, separator = "\n") => {
  const state = EditorState.create({ doc, extensions: EditorState.lineSeparator.of(separator) });
  return state.update({ changes: tidy(state.doc, { trim: false, finalNewline: false, ...o }) }).state.sliceDoc();
};

it("trims the ends of lines", () => {
  expect(tidied("a  \n\t\nb\t\n c", { trim: true })).toBe("a\n\nb\n c");
  expect(tidied("a  ", {})).toBe("a  ");
});

it("ends the file with one line break, the kind it already uses", () => {
  expect(tidied("a", { finalNewline: true })).toBe("a\n");
  expect(tidied("a\n", { finalNewline: true })).toBe("a\n");
  expect(tidied("", { finalNewline: true })).toBe("");
  expect(tidied("a\r\nb  ", { finalNewline: true, trim: true }, "\r\n")).toBe("a\r\nb\r\n");
  expect(tidied("a\n  ", { finalNewline: true, trim: true })).toBe("a\n");
});
