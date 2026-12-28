import type { EditorState, Text } from "@codemirror/state";
import { docText } from "./editor/setup";

/** An open file. Stays the same object for as long as the tab is open, unless it is renamed. */
export interface Buffer {
  state: EditorState;
  /** Content last read from or written to disk. */
  saved: string;
  /** The document that is written as exactly `saved`; null if none is, as with mixed line endings. */
  clean: Text | null;
}

/** Note what is on disk now; `written` is the state it was made from, or read into. */
export function setSaved(buffer: Buffer, saved: string, written: EditorState) {
  buffer.saved = saved;
  buffer.clean = docText(written) === saved ? written.doc : null;
}

export function makeBuffer(state: EditorState, saved: string): Buffer {
  const buffer: Buffer = { state, saved, clean: null };
  setSaved(buffer, saved, state);
  return buffer;
}

/** Runs on every key press. Documents share their unchanged parts, so this is quick however long they are. */
export const isChanged = (state: EditorState, buffer: Buffer): boolean => !buffer.clean?.eq(state.doc);

/** The same file with other text, as one change that can be undone. The cursor goes where they start to differ. */
export function replaceText(state: EditorState, text: string): EditorState {
  const next = state.toText(text);
  let from = 0;
  const [a, b] = [state.doc.toString(), next.toString()];
  while (from < a.length && a[from] === b[from]) from++;
  let end = 0;
  while (end < a.length - from && end < b.length - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const changes = { from, to: a.length - end, insert: next.slice(from, b.length - end) };
  return state.update({ changes, selection: { anchor: from } }).state;
}
