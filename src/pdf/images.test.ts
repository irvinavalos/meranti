import { expect, it } from "vitest";
import { outlines } from "./images";

it("completes the outline of each image and leaves out whole pages", () => {
  const image = [0.25, 0.25, 0.25, 0.5, 0.75, 0.25];
  const scan = [0, 0, 0, 1, 1, 0];
  expect(outlines([...image, ...scan])).toEqual([[[0.25, 0.25], [0.25, 0.5], [0.75, 0.5], [0.75, 0.25]]]);
  expect(outlines(null)).toEqual([]);
});
