import { EditorState } from "@codemirror/state";
import { undo } from "@codemirror/commands";
import { expect, test } from "vitest";
import { createEditorState, docText } from "./editor/setup";
import { copyName, folderOf, isWithin, joinPath, movedPath } from "./paths";

test("follows a rename", () => {
  expect(movedPath("a/b.tex", "a/b.tex", "c.tex")).toBe("c.tex");
  expect(movedPath("a/b/c.tex", "a", "x/y")).toBe("x/y/b/c.tex");
  expect(movedPath("ab/c.tex", "a", "x")).toBeNull();
  expect(isWithin("a/b", "a")).toBe(true);
  expect(isWithin("ab", "a")).toBe(false);
});

test("splits and joins", () => {
  expect([folderOf("a/b/c.tex"), folderOf("c.tex")]).toEqual(["a/b", ""]);
  expect([joinPath("a", "b"), joinPath("", "b")]).toEqual(["a/b", "b"]);
});

test("a renamed file keeps its text, cursor, undo steps and line endings", () => {
  const old = createEditorState("a.tex", "one\r\ntwo\r\n", []);
  const edited = old.update({ changes: { from: 0, insert: "x" }, selection: { anchor: 1 } }).state;
  const renamed = createEditorState("b.tex", docText(edited), [], edited);
  expect(docText(renamed)).toBe("xone\r\ntwo\r\n");
  expect(renamed.selection.main.head).toBe(1);
  let undone: EditorState = renamed;
  undo({ state: renamed, dispatch: (tr) => (undone = tr.state) });
  expect(docText(undone)).toBe("one\r\ntwo\r\n");
});

test("a copy gets the next number", () => {
  const name = (of: string, ...taken: string[]) => copyName(of, new Set([of, ...taken]));
  expect(name("homework1.tex")).toBe("homework2.tex");
  expect(name("homework1.tex", "homework2.tex")).toBe("homework3.tex");
  expect(name("sheet3-actions.tex")).toBe("sheet4-actions.tex");
  expect(name("hw09")).toBe("hw10");
  expect(name("hw01.tex")).toBe("hw02.tex");
  expect(name("main.tex")).toBe("main-2.tex");
  expect(name("main.tex", "main-2.tex")).toBe("main-3.tex");
  expect(name("exam2026.tex")).toBe("exam2026-2.tex");
  expect(name(".gitignore")).toBe(".gitignore-2");
});
