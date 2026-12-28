import { expect, test } from "vitest";
import { pointerAt } from "./links";

test("finds the command under the pointer that leads somewhere", () => {
  const line = "See~\\ref{a} and \\autocite[p.~3][]{b,c}, not \\textbf{d}.";
  const under = (text: string) => {
    const found = pointerAt(line, line.indexOf(text) + 1);
    return found && line.slice(found.from, found.to);
  };
  expect(under("a}")).toBe("\\ref{a}");
  expect(under("c}")).toBe("\\autocite[p.~3][]{b,c}");
  expect(under("and")).toBeNull();
  expect(under("d}")).toBeNull();
  expect(pointerAt("\\include{chapters/one}", 12)).toEqual({ from: 0, to: 22 });
});
