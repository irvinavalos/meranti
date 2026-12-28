import { expect, it } from "vitest";
import type { Diagnostic } from "./api";
import { doubts, pdfName } from "./handIn";

it("names the PDF after the sheet, or the folder if the sheet is only main.tex", () => {
  expect(pdfName("main.tex", "algebra week 2")).toBe("algebra week 2.pdf");
  expect(pdfName("sheets/hw2.tex", "algebra")).toBe("hw2.pdf");
});

it("has doubts about errors and undefined references, not about layout", () => {
  const d = (severity: Diagnostic["severity"], message: string): Diagnostic => ({ severity, message, file: null, line: null });
  expect(doubts({ diagnostics: [d("info", "Overfull \\hbox"), d("warning", "Font shape undefined")] })).toBeNull();
  expect(doubts({ diagnostics: [d("error", "x"), d("warning", "Reference `a' on page 1 undefined"), d("warning", "Citation 'b' on page 1 undefined")] })).toBe(
    "This PDF has 1 error, so parts may be missing or wrong, and 2 references to nothing, shown as question marks or keys.",
  );
});
