import { expect, it } from "vitest";
import { template } from "./editor/snippets";
import { BUILT_IN, active, chosen, clashes, newId, prefer, toggled, overview } from "./snippetSets";

const own = { id: "mine", name: "Mine", snippets: [{ name: "sum", text: "mine" }, { name: "no good", text: "x" }] };
const all = [own, ...BUILT_IN];

it("brings sets that go together, with places to fill in that work", () => {
  expect(clashes(BUILT_IN)).toEqual([]);
  for (const { text } of BUILT_IN.flatMap((s) => s.snippets)) {
    // A place can't have braces in it, or it would be written out as it is.
    const places = text.match(/\$\{\d(:[^{}\n]*)?\}/g) ?? [];
    expect(places.length).toBe(text.split(/\$\{/).length - 1);
    expect(template(text)).toContain(places[0] ?? "");
    expect(text.split("{").length).toBe(text.split("}").length);
  }
});

it("lets the set that comes first win", () => {
  const ids = toggled(["maths"], "mine");
  expect(ids).toEqual(["mine", "maths"]);
  expect(active(chosen(ids, all)).find((s) => s.name === "sum")?.text).toBe("mine");
  const [clash] = clashes(chosen(ids, all));
  expect([clash.winner.id, clash.loser.id, clash.names]).toEqual(["mine", "maths", ["sum"]]);
  const other = prefer(ids, "maths", "mine");
  expect(other).toEqual(["maths", "mine"]);
  expect(active(chosen(other, all)).find((s) => s.name === "sum")?.set).toBe("Everyday maths");
  expect(active(chosen(ids, all)).some((s) => s.name === "no good")).toBe(false);
});

it("leaves out sets that aren't here, and turns them off again", () => {
  expect(chosen(["gone", "logic", "logic"], all).map((s) => s.id)).toEqual(["logic"]);
  expect(toggled(["logic", "maths"], "logic")).toEqual(["maths"]);
});

it("gives new sets a name of their own", () => {
  expect(newId("Größe & Maß", [])).toBe("gro-e-ma");
  expect(newId("Logic", [])).toBe("logic-2");
  expect(newId("Mine", [own])).toBe("mine-2");
  expect(newId("!?", [])).toBe("set");
});

it("sums up what is on, missing or there twice", () => {
  const set = (id: string, ...names: string[]) => ({ id, name: id, snippets: names.map((name) => ({ name, text: name })) });
  const all = [set("a", "x", "y"), set("b", "y"), set("c", "y", "z")];
  const { on, missing, twice } = overview(["c", "gone", "a", "b"], all);
  expect(on.map((s) => s.id)).toEqual(["c", "a", "b"]);
  expect([missing, twice]).toEqual([["gone"], ["y"]]);
  expect(overview([], all)).toEqual({ on: [], missing: [], twice: [] });
});
