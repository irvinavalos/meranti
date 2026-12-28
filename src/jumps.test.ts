import { expect, test } from "vitest";
import { Jumps } from "./jumps";

const p = (path: string, at = 0) => ({ path, at });

test("goes back and forward", () => {
  const j = new Jumps();
  j.leave(p("a", 1));
  j.leave(p("a", 1)); // A jump may report its start twice.
  j.leave(p("b", 2));
  expect(j.back(p("c", 3))).toEqual(p("b", 2));
  expect(j.back(p("b", 2))).toEqual(p("a", 1));
  expect(j.back(p("a", 1))).toBeNull();
  expect(j.forward(p("a", 1))).toEqual(p("b", 2));
  expect(j.forward(p("b", 2))).toEqual(p("c", 3));
  expect(j.forward(p("c", 3))).toBeNull();
});

test("a new jump forgets the way forward", () => {
  const j = new Jumps();
  j.leave(p("a"));
  j.back(p("b"));
  j.leave(p("a"));
  expect(j.forward(p("x"))).toBeNull();
});

test("follows renamed files and drops deleted ones", () => {
  const j = new Jumps();
  j.leave(p("old"));
  j.leave(p("gone"));
  j.follow((path) => (path === "old" ? "new" : null));
  expect(j.back(p("x"))).toEqual(p("new"));
  expect(j.back(p("new"))).toBeNull();
});
