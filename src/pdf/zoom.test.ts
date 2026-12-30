import { expect, test } from "vitest";
import { isZoom, nextZoom, wheelZoom } from "./zoom";

test("steps up and down, and stops at the ends", () => {
  expect(nextZoom(0.86, 1)).toBe(1);
  expect(nextZoom(0.86, -1)).toBe(0.8);
  expect(nextZoom(1, 1)).toBe(1.25);
  expect(nextZoom(4, 1)).toBeNull();
  expect(nextZoom(0.33, -1)).toBeNull();
});

test("the wheel goes there and back, and never out of range", () => {
  const up = wheelZoom(1, { deltaY: -100, deltaMode: 0 });
  expect(up).toBeCloseTo(1.105, 2);
  expect(wheelZoom(up, { deltaY: 100, deltaMode: 0 })).toBeCloseTo(1);
  expect(wheelZoom(1, { deltaY: -3, deltaMode: 1 })).toBeCloseTo(1.127, 2);
  let zoom = 1;
  for (let i = 0; i < 100; i++) zoom = wheelZoom(zoom, { deltaY: -9999, deltaMode: 0 });
  expect(isZoom(zoom)).toBe(true);
  expect(isZoom(99) || isZoom("1")).toBe(false);
});
