// Pane sizes. The file list keeps its width when the window is resized; the
// editor and PDF share the rest in proportion.

export interface Sizes {
  /** Width of the file list in pixels. */
  side: number;
  /** The PDF's share of the space beside the file list, 0 to 1. */
  pdf: number;
}

export const DEFAULT_SIZES: Sizes = { side: 240, pdf: 0.5 };
export const MIN_SIDE = 160;
/** Width of the icon bar at the left edge, which `fitPanes` doesn't count. */
export const RAIL = 52;
/** Smallest width of the editor and of the PDF. */
export const MIN_PANE = 240;

export function isSizes(v: unknown): v is Sizes {
  const s = v as Sizes | null;
  return typeof s === "object" && s !== null && Number.isFinite(s.side) && Number.isFinite(s.pdf);
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Sizes in whole pixels that fit the window, whatever was asked for. */
export function fitPanes(sizes: Sizes, windowWidth: number, pdfShown: boolean, sideShown = true) {
  const maxSide = Math.max(MIN_SIDE, windowWidth - MIN_PANE * (pdfShown ? 2 : 1));
  const side = sideShown ? Math.round(clamp(sizes.side, MIN_SIDE, maxSide)) : 0;
  const rest = windowWidth - side;
  const minPdf = Math.min(MIN_PANE, rest / 2);
  const maxPdf = rest - minPdf;
  const pdf = Math.round(clamp(sizes.pdf * rest, minPdf, maxPdf));
  return { side, maxSide, pdf, minPdf, maxPdf, rest };
}
