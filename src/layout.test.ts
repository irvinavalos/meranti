import { describe, expect, it } from "vitest";
import { DEFAULT_SIZES, MIN_PANE, MIN_SIDE, fitPanes, isSizes } from "./layout";

describe("fitPanes", () => {
  it("shares the space beside the file list", () => {
    expect(fitPanes(DEFAULT_SIZES, 1400, true)).toMatchObject({ side: 240, pdf: 580 });
  });

  it("keeps every pane usable when dragged to the edge", () => {
    expect(fitPanes({ side: 0, pdf: 0 }, 1400, true)).toMatchObject({ side: MIN_SIDE, pdf: MIN_PANE });
    const wide = fitPanes({ side: 9999, pdf: 1 }, 1400, true);
    expect(wide.side + 2 * MIN_PANE).toBe(1400);
    expect(fitPanes({ side: 220, pdf: 1 }, 1400, true).pdf).toBe(1400 - 220 - MIN_PANE);
  });

  it("fits sizes from a large window into the smallest one", () => {
    const p = fitPanes({ side: 700, pdf: 0.9 }, 800, true);
    expect(p.pdf).toBeGreaterThanOrEqual(MIN_PANE);
    expect(800 - p.side - p.pdf).toBeGreaterThanOrEqual(MIN_PANE);
  });

  it("lets the file list grow further while the PDF is hidden", () => {
    expect(fitPanes({ side: 9999, pdf: 0.5 }, 1400, false).side).toBe(1400 - MIN_PANE);
  });
});

it("rejects damaged stored sizes", () => {
  expect(isSizes(DEFAULT_SIZES)).toBe(true);
  for (const bad of [null, 3, {}, { side: "220", pdf: 0.5 }, { side: 220, pdf: null }]) {
    expect(isSizes(bad)).toBe(false);
  }
});
