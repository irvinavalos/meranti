// Interface choices that belong to this computer, not to a project.
import { useCallback, useState } from "react";

function load<T>(key: string, fallback: T, valid: (v: unknown) => v is T): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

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
  return [value, set] as const;
}

export const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

export type Side = "left" | "right";
export const isSide = (v: unknown): v is Side => v === "left" || v === "right";

export type SideTab = "files" | "git";
export const isSideTab = (v: unknown): v is SideTab => v === "files" || v === "git";
