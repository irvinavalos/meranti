import { expect, test } from "vitest";
import { fuzzy, rankBy } from "./fuzzy";

const best = (query: string, ...items: string[]) => rankBy(query, items, (i) => i).map((r) => r.item);

test("finds letters in order, and only then", () => {
  expect(fuzzy("mtx", "main.tex")?.at).toEqual([0, 5, 7]);
  expect(fuzzy("xtm", "main.tex")).toBeNull();
  expect(fuzzy("two ch", "chapters/two.tex")?.at).toEqual([0, 1, 9, 10, 11]);
  expect(fuzzy("", "anything")?.at).toEqual([]);
});

test("prefers names, starts of words and runs", () => {
  expect(best("two", "chapters/network.tex", "chapters/two.tex", "the/weird/one.tex")[0]).toBe("chapters/two.tex");
  expect(best("tp", "Settings: open the panel", "Toggle PDF")[0]).toBe("Toggle PDF");
  expect(best("main", "domain.tex", "main.tex")[0]).toBe("main.tex");
  // The first m is not the one to take.
  expect(fuzzy("method", "my method")?.at).toEqual([3, 4, 5, 6, 7, 8]);
});

test("keeps the order without a query", () => {
  expect(best(" ", "b", "a")).toEqual(["b", "a"]);
});
