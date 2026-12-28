import { expect, it } from "vitest";
import { snippetBefore, template } from "./snippets";

it("leaves the braces and maths of LaTeX alone", () => {
  expect(template("\\{ ${x} #{ \\\\{ ${1:a} ${0}")).toBe("\\\\{ $\\{x} #\\{ \\\\\\{ ${1:a} ${0}");
  expect(template("\\${1}{x}")).toBe("\\\\${1}{x}");
});

it("expands whole words, the longest name first", () => {
  const all = ["fig", "bigfig", ";a"].map((name) => ({ name, text: name }));
  const found = (before: string) => snippetBefore(before, all)?.name;
  expect(found("a bigfig")).toBe("bigfig");
  expect(found("(fig")).toBe("fig");
  expect(found("config")).toBeUndefined();
  expect(found("\\fig")).toBeUndefined();
  expect(found("x;a")).toBe(";a");
});
