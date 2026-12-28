import { expect, it } from "vitest";
import { chooseMain, passedOver } from "./documents";

const documents = [
  { path: "hw1.tex", parts: ["macros.tex"] },
  { path: "hw2.tex", parts: ["macros.tex", "two/a.tex"] },
];

it("compiles the open document, or the one that the open file belongs to", () => {
  expect(chooseMain(documents, null, "hw2.tex", "hw1.tex")).toBe("hw2.tex");
  expect(chooseMain(documents, null, "two/a.tex", "hw1.tex")).toBe("hw2.tex");
  // Part of both, or of none: the one before.
  expect(chooseMain(documents, null, "macros.tex", "hw2.tex")).toBe("hw2.tex");
  expect(chooseMain(documents, null, "plot.py", "hw2.tex")).toBe("hw2.tex");
  expect(chooseMain(documents, null, "plot.py", "gone.tex")).toBe("hw1.tex");
  expect(chooseMain([], null, "a.tex", null)).toBeNull();
});

it("keeps to the settings, and knows when to say so", () => {
  expect(chooseMain(documents, "hw1.tex", "hw2.tex", "hw2.tex")).toBe("hw1.tex");
  expect(passedOver(documents, "hw1.tex", "hw2.tex")).toBe(true);
  for (const active of ["hw1.tex", "macros.tex", "two/a.tex", null]) expect(passedOver(documents, "hw1.tex", active)).toBe(false);
  expect(passedOver(documents, null, "hw2.tex")).toBe(false);
});
