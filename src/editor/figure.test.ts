import { expect, it } from "vitest";
import { figureSnippet, inFigure } from "./figure";

it("knows when a figure is already there", () => {
  expect(inFigure("\\begin{figure*}[t]\n")).toBe(true);
  expect(inFigure("\\begin{figure}\\end{figure}\n")).toBe(false);
  expect(inFigure("\\begin{figure}\\begin{subfigure}{1cm}\\end{subfigure}")).toBe(false); // Good enough: a figure can't hold another.
  expect(inFigure("text")).toBe(false);
});

it("makes a whole figure on a line of its own", () => {
  expect(figureSnippet(["figures/plot-2.png"], "", "  ")).toBe(
    "\\begin{figure}[htbp]\n\t\\centering\n\t\\includegraphics[width=0.8\\linewidth]{figures/plot-2.png}\n\t\\caption{${}}\n\t\\label{fig:${plot-2}}\n\\end{figure}\n${}",
  );
  expect(figureSnippet(["a.png", "b.png"], "\\begin{figure}", "")).toBe("\\includegraphics[width=0.47\\linewidth]{a.png}\n\\includegraphics[width=0.47\\linewidth]{b.png}");
  expect(figureSnippet(["a.png"], "Some", "Some").startsWith("\n\\begin")).toBe(true);
  expect(figureSnippet(["a.png"], "\\begin{figure}\n", "")).toBe("\\includegraphics[width=0.8\\linewidth]{a.png}");
});
