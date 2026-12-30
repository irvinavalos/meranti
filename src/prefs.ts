// Interface choices that belong to this computer, not to a project.
import { useCallback, useEffect, useState } from "react";

function load<T>(key: string, fallback: T, valid: (v: unknown) => v is T): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

const CHANGED = "prefs-changed";
/** After something else than `usePref` wrote them. */
export const rereadPrefs = () => dispatchEvent(new Event(CHANGED));

/** Like useState, but remembered between sessions. */
export function usePref<T>(key: string, fallback: T, valid: (v: unknown) => v is T) {
  const [value, setValue] = useState(() => load(key, fallback, valid));
  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch (e) {
        console.error(e); // Still applies to this session.
      }
    },
    [key],
  );
  useEffect(() => {
    const reread = () => setValue(load(key, fallback, valid));
    addEventListener(CHANGED, reread);
    return () => removeEventListener(CHANGED, reread);
  }, [key, fallback, valid]);
  return [value, set] as const;
}

export const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const isString = (v: unknown): v is string => typeof v === "string";

export type Side = "left" | "right";
export const isSide = (v: unknown): v is Side => v === "left" || v === "right";

export type SideTab = "files" | "search" | "git";
export const isSideTab = (v: unknown): v is SideTab => v === "files" || v === "search" || v === "git";

export type Theme = "system" | "light" | "dark";
export const isTheme = (v: unknown): v is Theme => v === "system" || v === "light" || v === "dark";

/** Text sizes of the editor, in pixels. */
export const EDITOR_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 24];
export const DEFAULT_EDITOR_SIZE = 14;
export const isEditorSize = (v: unknown): v is number => EDITOR_SIZES.includes(v as number);

/** Height of the editor's lines, as a multiple of the text size. */
export const LINE_SPACINGS = { compact: 1.45, normal: 1.7, relaxed: 2 };
export type LineSpacing = keyof typeof LINE_SPACINGS;
export const isLineSpacing = (v: unknown): v is LineSpacing => Object.keys(LINE_SPACINGS).includes(v as string);

/** Height of a line in the file list and other lists, in pixels. */
export const ROW_SPACINGS = { compact: 25, normal: 28, roomy: 32 };
export type RowSpacing = keyof typeof ROW_SPACINGS;
export const isRowSpacing = (v: unknown): v is RowSpacing => Object.keys(ROW_SPACINGS).includes(v as string);

/** Corners of buttons, fields and panels, in pixels. Null leaves them to the theme. */
export const CORNERS = { round: null, slight: [3, 4, 6], square: [0, 0, 0] };
export type Corners = keyof typeof CORNERS;
export const isCorners = (v: unknown): v is Corners => Object.keys(CORNERS).includes(v as string);

/**
 * For someone who used the app before some defaults changed: writes down what they had, so that
 * nothing changes for them. Runs before anything reads its choices.
 */
export function keepOldChoices(store: Pick<Storage, "getItem" | "setItem">) {
  const read = (key: string): unknown => {
    try {
      return JSON.parse(store.getItem(key) ?? "null");
    } catch {
      return null;
    }
  };
  try {
    if (read("defaults") !== null) return;
    if (read("recent") !== null) {
      const options = read("editor.options");
      store.setItem("editor.options", JSON.stringify({ spelling: false, linkEnds: false, ...(isRecord(options) ? options : {}) }));
      if (read("spelling.language") === null) store.setItem("spelling.language", '"en-US"');
      if (read("snippet.defaults") === null) store.setItem("snippet.defaults", '["mine"]');
    }
    store.setItem("defaults", "2");
  } catch (e) {
    console.error(e); // Then the new ones apply.
  }
}
