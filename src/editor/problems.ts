import { type Diagnostic as Mark, setDiagnostics } from "@codemirror/lint";
import type { EditorState, Text, TransactionSpec } from "@codemirror/state";
import type { Diagnostic } from "../api";
import { explain } from "../explain";

/** Editor marks for the compile problems in one file. Layout remarks stay in the panel. */
export function marksFor(doc: Text, path: string, problems: readonly Diagnostic[]): Mark[] {
  const marks: Mark[] = [];
  for (const d of problems) {
    if (d.file !== path || !d.line || d.severity === "info") continue;
    // The file may have got shorter since it was compiled.
    const line = doc.line(Math.min(d.line, doc.lines));
    const indent = line.text.length - line.text.trimStart().length;
    marks.push({
      from: line.from + (indent === line.length ? 0 : indent),
      to: line.to,
      severity: d.severity,
      message: [d.message, d.severity === "error" && explain(d.message)].filter(Boolean).join("\n"),
    });
  }
  return marks;
}

export const showProblems = (state: EditorState, path: string, problems: readonly Diagnostic[]): TransactionSpec =>
  setDiagnostics(state, marksFor(state.doc, path, problems));
