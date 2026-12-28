import { unifiedMergeView } from "@codemirror/merge";
import { EditorState, Text, type Extension } from "@codemirror/state";
import { EditorView, highlightSpecialChars } from "@codemirror/view";
import { readOnlySetup } from "../editor/setup";
import { wordDiff } from "./words";

const theme = EditorView.theme({
  "&.cm-merge-b .cm-changedLine, & .cm-inlineChangedLine": { backgroundColor: "var(--diff-new-line)" },
  "&.cm-merge-b .cm-changedText": { background: "var(--diff-new)", borderRadius: "2px" },
  "& .cm-deletedChunk": { backgroundColor: "var(--diff-old-line)" },
  "&.cm-merge-b .cm-deletedText, & .cm-deletedChunk .cm-deletedText": {
    background: "var(--diff-old)",
    borderRadius: "2px",
  },
  "& .cm-deletedText del": { textDecoration: "line-through" },
  "& .cm-changedLineGutter, & .cm-inlineChangedLineGutter": { background: "var(--accent) !important" },
  "& .cm-deletedLineGutter": { background: "var(--error) !important" },
  "& .cm-collapsedLines": { color: "var(--faint)", background: "var(--panel) !important" },
});

/** Lines exactly as in the file; a \r stays part of its line. */
export const linesOf = (text: string): Text => Text.of(text.split("\n"));

/** Both versions in one text: removed parts are shown where they used to be. */
export function diffState(path: string, old: string, now: string, extra: Extension = []): EditorState {
  return EditorState.create({
    doc: linesOf(now),
    extensions: [
      readOnlySetup(path),
      unifiedMergeView({
        original: linesOf(old),
        mergeControls: false,
        // A changed word in a paragraph-long line is marked inside the line.
        allowInlineDiffs: true,
        collapseUnchanged: { margin: 3, minSize: 6 },
        diffConfig: { override: wordDiff },
      }),
      highlightSpecialChars(),
      theme,
      extra,
    ],
  });
}

/** One version only, for a file that was added or deleted. */
export const plainState = (path: string, text: string): EditorState =>
  EditorState.create({ doc: linesOf(text), extensions: readOnlySetup(path) });
