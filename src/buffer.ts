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
