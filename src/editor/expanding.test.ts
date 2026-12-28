import { expect, it } from "vitest";
import { BUILT_IN, active } from "../snippetSets";
import { asFormula, expansion, preview, setSnippets, snippetsFor } from "./snippets";

const all = active(BUILT_IN);
const get = (name: string) => all.find((s) => s.name === name)!;

it("puts a formula around a snippet, with a place to go on", () => {
  expect(asFormula(get("fa").text)).toBe("$\\forall ${1}$${0}");
  expect(asFormula(get("frac").text)).toBe("$\\frac{${1}}{${2}}${3}$${0}");
});

it("expands as before in maths", () => {
  for (const name of ["fa", "and", "frac", "cd"]) expect(expansion(get(name), "maths", "none")).toBe(get(name).text);
  expect(expansion(get("fa"), "maths", "word")).toBe(get("fa").text);
  expect(expansion(get("frac"), "maths", "word")).toBeNull();
  expect(expansion(get("frac"), "maths", "text")).toBe(get("frac").text);
});

it("makes a formula in prose, but leaves words as words", () => {
  expect(expansion(get("NN"), "prose", "none")).toBe("$\\mathbb{N}${1}$${0}");
  expect(expansion(get("NN"), "prose", "word")).toBe("$\\mathbb{N}$");
  expect(expansion(get("frac"), "prose", "text")).toContain("$\\frac");
  for (const name of ["empty", "and", "sum"]) expect(expansion(get(name), "prose", "none")).toBeNull();
  for (const name of ["pf", "ali", "graph"]) expect(expansion(get(name), "prose", "text")).toBe(get(name).text);
  expect(expansion(get("fa"), "other", "text")).toBeNull();
});

it("leaves the user's own as they are, but knows copies of Underleaf's", () => {
  const own = active([{ id: "x", name: "x", snippets: [{ name: "hi", text: "\\alpha" }, { name: "every", text: "\\forall " }] }]);
  expect(expansion(own[0], "prose", "none")).toBe("\\alpha");
  expect(expansion(own[1], "prose", "none")).toBe("$\\forall ${1}$${0}");
});

it("finds snippets by name, and by the command they put in", () => {
  setSnippets(all);
  expect(snippetsFor("fra").map((s) => s.name)[0]).toBe("frac");
  expect(snippetsFor("forall").map((s) => s.name)).toEqual(["fa"]);
  expect(snippetsFor("curvearrow").map((s) => s.name)).toEqual(["act"]);
  expect(preview(get("frac").text)).toBe("\\frac{}{}");
  expect(preview(get("ali").text)).toContain("\\begin{align*} &= \\\\ &=");
});
