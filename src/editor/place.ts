// What the status bar says about the cursor. Kept apart from the app's state,
// so that moving the cursor draws two buttons again and not the whole window.
import type { EditorState } from "@codemirror/state";
import { useSyncExternalStore } from "react";

export interface CursorPlace {
  /** Both counted from 1. */
  line: number;
  column: number;
  /** Characters selected. */
  selected: number;
  cursors: number;
}
export interface VimStatus {
  /** Such as "normal" or "visual line". */
  mode: string;
  /** Keys of a command that isn't finished. */
  keys: string;
}

function store<T extends object>() {
  let now: T | null = null;
  const listeners = new Set<() => void>();
  const same = (a: T | null, b: T | null) => a === b || (!!a && !!b && (Object.keys(a) as (keyof T)[]).every((k) => a[k] === b[k]));
  const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));
  return {
    set(next: T | null) {
      if (same(now, next)) return;
      now = next;
      for (const f of listeners) f();
    },
    use: () => useSyncExternalStore(subscribe, () => now),
  };
}

/** Null while no file is shown. */
export const cursorPlace = store<CursorPlace>();
/** Null while Vim mode is off. */
export const vimStatus = store<VimStatus>();

export function placeOf(state: EditorState): CursorPlace {
  const { main, ranges } = state.selection;
  const line = state.doc.lineAt(main.head);
  return {
    line: line.number,
    column: main.head - line.from + 1,
    selected: ranges.reduce((n, r) => n + r.to - r.from, 0),
    cursors: ranges.length,
  };
}
