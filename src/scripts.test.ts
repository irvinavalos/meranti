import { expect, test } from "vitest";
import { addOutput, hintFor, languageOf, placesIn, programOf, readPrograms } from "./scripts";

test("scripts are known by their names", () => {
  expect(["a/b.py", "x.R", "x.jl", "x.m", "main.tex", "py"].map(languageOf)).toEqual(["python", "r", "julia", "octave", null, null]);
});

test("an empty or unknown choice of program means the usual one", () => {
  const programs = readPrograms({ python: "/opt/python", r: " ", julia: 3, ruby: "ruby" });
  expect(programs).toEqual({ python: "/opt/python", r: " " });
  expect([programOf("python", programs), programOf("r", programs), programOf("julia", programs)]).toEqual(["/opt/python", "Rscript", "julia"]);
});

test("output is put together, with progress bars on one line", () => {
  expect(["one\n10%", "\r20%", "\r", "30%\r\n", "end"].reduce(addOutput, "")).toBe("one\n30%\nend");
  expect(addOutput("", "\x1b[31mred\x1b[0m")).toBe("red");
});

test("long output loses its start, at the end of a line", () => {
  const text = addOutput("", "0123456789\n".repeat(10_000));
  expect(text.length).toBeLessThan(60_100);
  expect(text.split("\n").slice(0, 2)).toEqual(["[The start was left out.]", "0123456789"]);
});

test("places in the project's scripts can be followed, others not", () => {
  expect(placesIn('  File "/home/me/p/./scripts/a b.py", line 12, in main', "/home/me/p")).toEqual([
    { text: "  " },
    { text: 'File "scripts/a b.py", line 12', at: { file: "scripts/a b.py", line: 12 } },
    { text: ", in main" },
  ]);
  expect(placesIn("[1] top-level scope @ ./sim/run.jl:7", "/p")[1]).toEqual({ text: "sim/run.jl:7", at: { file: "sim/run.jl", line: 7 } });
  for (const text of ['File "/usr/lib/python3/json.py", line 3', 'File "<string>", line 1', "/other/x.jl:3", "../x.py:3", "~/x.py:3", "at 12:30", ""])
    expect(placesIn(text, "/p")).toEqual([{ text }]);
});

test("a missing package is explained", () => {
  const output = "Traceback\nModuleNotFoundError: No module named 'scipy.stats'\n";
  expect(hintFor(output, "python3", null)).toContain("Python (python3) doesn't have the package scipy.");
  expect(hintFor(output, "python3", ".venv")).toMatch(/\.venv\/bin\/pip install scipy$/);
  expect(hintFor("ValueError", "python3", null)).toBeNull();
});
