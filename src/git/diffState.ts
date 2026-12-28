import { getChunks, unifiedMergeView, type Chunk } from "@codemirror/merge";
import { EditorState, Text } from "@codemirror/state";
import { EditorView, highlightSpecialChars } from "@codemirror/view";
import { readOnlySetup } from "../editor/setup";
import "./chunks"; // Changes how the merge package groups lines.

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
  // Wide enough to keep the boxes clear of the scrollbar, which grows under the pointer.
  "& .with-ticks": { paddingRight: "44px" },
  "& .cm-deletedChunk .cm-chunkButtons": { insetInlineEnd: "20px" },
  "& .cm-chunkButtons input": { width: "14px", height: "14px", margin: "4px 0", accentColor: "var(--accent)" },
  "& .cm-collapsedLines": { color: "var(--faint)", background: "var(--panel) !important" },
});

/** Lines exactly as in the file; a \r stays part of its line. */
export const linesOf = (text: string): Text => Text.of(text.split("\n"));

/** A tick box beside each change. */
export interface Ticks {
  checked: boolean;
  label: string;
  onTick: (chunk: Chunk) => void;
}

function tickBox({ checked, label, onTick }: Ticks): HTMLElement {
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = checked;
  box.title = label;
  box.setAttribute("aria-label", label);
  box.onmousedown = (e) => e.stopPropagation();
  box.onclick = (e) => {
    e.preventDefault(); // It moves to the other side once git has done it.
    const editor = box.closest<HTMLElement>(".cm-editor");
    const view = editor && EditorView.findFromDOM(editor);
    const widget = box.closest(".cm-deletedChunk");
    if (!view || !widget) return;
    const at = view.posAtDOM(widget);
    const chunk = getChunks(view.state)?.chunks.find((c) => c.fromB === at);
    if (chunk) onTick(chunk);
  };
  return box;
}

/** Both versions in one text: removed parts are shown where they used to be. */
export function diffState(path: string, old: string, now: string, ticks: Ticks | null): EditorState {
  return EditorState.create({
    doc: linesOf(now),
    extensions: [
      readOnlySetup(path),
      unifiedMergeView({
        original: linesOf(old),
        // Asked for twice per change; we need only one control.
        mergeControls: ticks ? (type) => (type === "accept" ? tickBox(ticks) : document.createElement("span")) : false,
        // A changed word in a paragraph-long line is marked inside the line.
        allowInlineDiffs: true,
        collapseUnchanged: { margin: 3, minSize: 6 },
      }),
      highlightSpecialChars(),
      theme,
      ticks ? EditorView.contentAttributes.of({ class: "with-ticks" }) : [],
    ],
  });
}

/** One version only, for a file that was added or deleted. */
export const plainState = (path: string, text: string): EditorState =>
  EditorState.create({ doc: linesOf(text), extensions: readOnlySetup(path) });
