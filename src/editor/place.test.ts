import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { placeOf } from "./place";

it("counts lines and columns from 1", () => {
  const state = EditorState.create({ doc: "one\ntwo", selection: { anchor: 5 } });
  expect(placeOf(state)).toEqual({ line: 2, column: 2, selected: 0, cursors: 1 });
});

it("adds up what several cursors select", () => {
  const state = EditorState.create({
    doc: "one two",
    selection: EditorSelection.create([EditorSelection.range(0, 3), EditorSelection.range(4, 6)], 1),
    extensions: EditorState.allowMultipleSelections.of(true),
  });
  expect(placeOf(state)).toEqual({ line: 1, column: 7, selected: 5, cursors: 2 });
});
