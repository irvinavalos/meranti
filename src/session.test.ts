import { beforeEach, expect, test, vi } from "vitest";
import { forgetProject, keepSession, openedProject, recentProjects } from "./session";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});

const empty = { tabs: [], active: null };
const session = { tabs: [{ path: "a.tex", at: 5 }], active: "a.tex", main: "b.tex" };

test("remembers projects, the last opened first, and what was open", () => {
  expect(openedProject("/a", "a")).toEqual(empty);
  keepSession("/a", session);
  openedProject("/b", "b");
  keepSession("/a", session);
  expect(recentProjects().map((r) => r.root)).toEqual(["/b", "/a"]);
  expect(openedProject("/a", "a")).toEqual(session);
  expect(recentProjects().map((r) => r.root)).toEqual(["/a", "/b"]);
  forgetProject("/a");
  keepSession("/a", session); // Not brought back by a late save.
  expect(recentProjects().map((r) => r.root)).toEqual(["/b"]);
});

test("ignores what it can't read", () => {
  localStorage.setItem("recent", "{");
  expect(recentProjects()).toEqual([]);
  localStorage.setItem("recent", JSON.stringify([{ root: "/a" }, { root: "/b", name: "b", session: { tabs: [{ path: 1 }], active: null } }, { root: "/c", name: "c", session }]));
  expect(recentProjects().map((r) => r.root)).toEqual(["/c"]);
});
