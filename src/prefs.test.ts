import { expect, test } from "vitest";
import { readOptions } from "./editor/options";
import { keepOldChoices } from "./prefs";
import { MINE } from "./snippetSets";

const storeOf = (start: Record<string, string>) => {
  const all = new Map(Object.entries(start));
  return { all, getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v) };
};

test("new defaults are only for new users", () => {
  const fresh = storeOf({});
  keepOldChoices(fresh);
  expect([...fresh.all.keys()]).toEqual(["defaults"]);
  expect(readOptions({})).toMatchObject({ spelling: true, linkEnds: true });
  // Later they have projects too.
  fresh.setItem("recent", "[]");
  keepOldChoices(fresh);
  expect(fresh.all.has("editor.options")).toBe(false);

  const old = storeOf({ recent: "[]", "editor.options": '{"wrap":false,"linkEnds":true}' });
  keepOldChoices(old);
  expect(readOptions(JSON.parse(old.all.get("editor.options")!))).toMatchObject({ wrap: false, spelling: false, linkEnds: true });
  expect(JSON.parse(old.all.get("snippet.defaults")!)).toEqual([MINE]);
  expect(old.all.get("spelling.language")).toBe('"en-US"');
});
