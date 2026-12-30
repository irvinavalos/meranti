import { expect, it } from "vitest";
import { allChoices, readChoices, takeChoices, writeChoices } from "./choices";

const storeOf = (all: Record<string, unknown>) => {
  const kept = new Map(Object.entries(all).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), get: (k: string) => JSON.parse(kept.get(k) ?? "null") };
};
const set = (id: string, name: string, text: string) => ({ id, name, snippets: [{ name: "a", text }] });

it("takes everything to an empty computer, but not what belongs to the old one", () => {
  const old = storeOf({ theme: "dark", "snippet.sets": [set("mine", "My snippets", "x")], "snippet.defaults": ["mine", "logic"], "preamble.parts": [{ id: "own", name: "Own", text: "\\usepackage{x}" }], recent: [{}], "scripts.programs": { py: "evil" }, "new.author": "N" });
  const text = writeChoices(allChoices(old, [{ name: "t", css: "a" }], ["w"]));
  for (const no of ["recent", "evil", "author"]) expect(text).not.toContain(no);
  const read = readChoices(text)!;
  expect([read.themes, read.words]).toEqual([[{ name: "t", css: "a" }], ["w"]]);
  const next = storeOf({ "editor.size": 20 });
  expect(takeChoices(next, read)).toEqual(["My snippets", "Own"]);
  for (const key of ["theme", "snippet.sets", "snippet.defaults", "preamble.parts"]) expect(next.get(key)).toEqual(old.get(key));
  expect(next.get("editor.size")).toBeNull();
  // Again changes nothing.
  expect(takeChoices(next, read)).toEqual([]);
  expect(next.get("snippet.sets")).toEqual(old.get("snippet.sets"));
});

it("never replaces a set or part that is different", () => {
  const store = storeOf({ "snippet.sets": [set("mine", "My snippets", "x")], "preamble.parts": [{ id: "own", name: "Own", text: "1" }] });
  const file = readChoices(writeChoices({ settings: { "snippet.defaults": ["mine", "maths"] }, sets: [set("mine", "My snippets", "y")], parts: [{ id: "own", name: "Own", text: "2" }] }))!;
  expect(takeChoices(store, file)).toEqual(["My snippets 2", "Own 2"]);
  expect(store.get("snippet.sets")).toEqual([set("mine", "My snippets", "x"), set("my-snippets-2", "My snippets 2", "y")]);
  expect(store.get("snippet.defaults")).toEqual(["my-snippets-2", "maths"]);
  expect(store.get("preamble.parts").map((p: { id: string }) => p.id)).toEqual(["own", "own-2"]);
  expect(takeChoices(store, file)).toEqual([]);
});

it("keeps snippets from before there were sets", () => {
  const store = storeOf({ snippets: [{ name: "a", text: "x" }] });
  expect(allChoices(store, [], []).sets).toEqual([set("mine", "My snippets", "x")]);
  takeChoices(store, readChoices(writeChoices({ sets: [set("other", "Other", "z")] }))!);
  expect(store.get("snippet.sets")).toEqual([set("mine", "My snippets", "x"), set("other", "Other", "z")]);
});

it("knows other files, and leaves out what it doesn't know", () => {
  for (const other of ["", "{}", "[1]", '{"meranti": "x"}']) expect(readChoices(other)).toBeNull();
  expect(readChoices('{"meranti": 2, "settings": {"theme": "dark", "scripts.programs": {}, "recent": []}, "sets": [1], "words": "x"}')).toEqual({ settings: { theme: "dark" }, sets: [], parts: [], themes: [], words: [] });
});
