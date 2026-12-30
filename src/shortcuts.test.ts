import { afterEach, expect, test } from "vitest";
import app from "./App.tsx?raw";
import { ALL, PALETTE_ONLY, SHORTCUTS, VIM_KEYS, clashes, comboOf, findShortcuts, keysOf, matches, readChanges, refusal, setShortcuts, tip } from "./shortcuts";

afterEach(() => setShortcuts({}));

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

test("writes keys for tooltips", () => {
  expect(tip("Next change", "nextChange")).toBe("Next change (F7)");
  setShortcuts({ nextChange: [] });
  expect(tip("Next change", "nextChange")).toBe("Next change");
});

test("finds by name, group and keys", () => {
  const found = (q: string) => findShortcuts(q).flatMap(([, items]) => items);
  expect(found("")).toHaveLength(Object.keys(SHORTCUTS).length);
  expect(found("ctrl+j")).toEqual(["findCursor"]);
  expect(found("git message")).toEqual(["commitBox", "commit"]);
  expect(found("nonsense")).toEqual([]);
});

test("reads the keys the user chose instead", () => {
  setShortcuts(readChanges({ compile: ["Ctrl+Shift+B"], open: [] }));
  expect(matches(press("s", { ctrlKey: true }), "compile")).toBe(false);
  expect(matches(press("B", { ctrlKey: true, shiftKey: true }), "compile")).toBe(true);
  expect(matches(press("o", { ctrlKey: true }), "open")).toBe(false);
});

test("every command without keys is on the list of commands", () => {
  expect(PALETTE_ONLY.filter((id) => !app.includes(`command("${id}", `) && !app.includes(`: "${id}"`))).toEqual([]);
});

test("gives keys to a command that has none", () => {
  expect(PALETTE_ONLY).toContain("pull");
  expect(PALETTE_ONLY).not.toContain("compile");
  expect(keysOf("pull")).toEqual([]);
  setShortcuts(readChanges({ pull: ["Ctrl+Alt+U"] }));
  expect(matches(press("u", { ctrlKey: true, altKey: true }), "pull")).toBe(true);
  expect(clashes("push", "Ctrl+Alt+U")).toEqual(["pull"]);
});

test("leaves out what can't be a shortcut", () => {
  expect(readChanges({ compile: "Ctrl+B", gone: ["Ctrl+B"], open: ["nonsense keys"], find: ["Ctrl+F"], search: ["Ctrl+Shift+Alt+F"] })).toEqual({ search: ["Ctrl+Shift+Alt+F"] });
});

test("names a key by what it writes without Shift", () => {
  expect(comboOf({ ...press("{", { ctrlKey: true, shiftKey: true }), keyCode: 219 })).toBe("Ctrl+Shift+[");
  expect(comboOf(press("ArrowUp", { altKey: true }))).toBe("Alt+Up");
  expect(comboOf(press(" ", { ctrlKey: true }))).toBe("Ctrl+Space");
  expect(comboOf(press("Control", { ctrlKey: true }))).toBeNull();
});

test("the usual keys can all be pressed, and don't clash", () => {
  for (const id of ALL) for (const key of keysOf(id)) expect([id, key, clashes(id, key)]).toEqual([id, key, []]);
});

test("finds clashes, but only where both shortcuts work", () => {
  expect(clashes("compile", "Ctrl+P")).toEqual(["goToFile"]);
  expect(clashes("find", "Ctrl+Z")).toEqual(["undo"]);
  expect(clashes("rename", "Ctrl+Z")).toEqual([]);
  expect(clashes("commit", "Ctrl+S")).toEqual([]);
});

test("refuses keys that writing needs", () => {
  expect(refusal("compile", "A")).toMatch(/type/);
  expect(refusal("compile", "Ctrl+C")).toMatch(/writing/);
  expect(refusal("compile", "F5")).toBeNull();
  expect(refusal("rename", "R")).toBeNull();
});

test("knows Vim's keys", () => {
  expect(["Ctrl+D", "Ctrl+[", "Ctrl+W"].every((k) => VIM_KEYS.test(k))).toBe(true);
  expect(["Ctrl+Shift+D", "Ctrl+P", "Alt+D"].some((k) => VIM_KEYS.test(k))).toBe(false);
});
