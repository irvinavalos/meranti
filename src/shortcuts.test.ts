import { expect, test } from "vitest";
import { SHORTCUTS, editorKey, findShortcuts, matches, tip } from "./shortcuts";

const press = (key: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>> = {}) => ({
  key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods,
});

test("matches a combination exactly", () => {
  expect(matches(press("s", { ctrlKey: true }), "compile")).toBe(true);
  expect(matches(press("S", { ctrlKey: true }), "compile")).toBe(true); // Caps Lock
  expect(matches(press("Enter", { ctrlKey: true }), "compile")).toBe(true);
  expect(matches(press("s"), "compile")).toBe(false);
  expect(matches(press("s", { ctrlKey: true, altKey: true }), "compile")).toBe(false);
  expect(matches(press("F7"), "nextChange")).toBe(true);
  expect(matches(press("F7", { shiftKey: true }), "nextChange")).toBe(false);
  expect(matches(press("F7", { shiftKey: true }), "previousChange")).toBe(true);
});

test("takes plus and equals for the same key", () => {
  expect(matches(press("=", { ctrlKey: true }), "biggerText")).toBe(true);
  expect(matches(press("+", { ctrlKey: true, shiftKey: true }), "biggerText")).toBe(true);
  expect(matches(press("+", { ctrlKey: true }), "biggerText")).toBe(true); // On the number pad.
});

test("writes keys for tooltips and for CodeMirror", () => {
  expect(tip("Next change", "nextChange")).toBe("Next change (F7)");
  expect(editorKey("choice1")).toBe("Alt-1");
});

test("finds by name, group and keys", () => {
  const found = (q: string) => findShortcuts(q).flatMap(([, items]) => items);
  expect(found("")).toHaveLength(Object.keys(SHORTCUTS).length);
  expect(found("ctrl+j")).toEqual([SHORTCUTS.findCursor]);
  expect(found("git message")).toEqual([SHORTCUTS.commitBox, SHORTCUTS.commit]);
  expect(found("nonsense")).toEqual([]);
});
