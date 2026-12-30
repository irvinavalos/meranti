// The links of a page: to other places in the PDF, and to the web.
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { Box } from "./find";

export interface Link extends Box {
  /** An address, or a place in the PDF as PDF.js names it. */
  to: { url: string } | { dest: unknown };
}

/** A page counted from 1, and how far down it, in points. */
export interface Spot {
  page: number;
  y: number;
}

/** Only these are opened. */
const ADDRESS = /^(?:https?:\/\/|mailto:)[^\s\p{Cc}]+$/iu;

export async function linksOf(page: PDFPageProxy): Promise<Link[]> {
  const view = page.getViewport({ scale: 1 });
  const all = await page.getAnnotations();
  return all.flatMap((a): Link[] => {
    if (a.subtype !== "Link") return [];
    const to = a.dest ? { dest: a.dest as unknown } : ADDRESS.test(a.url ?? "") ? { url: a.url as string } : null;
    if (!to) return [];
    const [x1, y1] = view.convertToViewportPoint(a.rect[0], a.rect[1]);
    const [x2, y2] = view.convertToViewportPoint(a.rect[2], a.rect[3]);
    return [{ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), to }];
  });
}

/** How far from the bottom a place is; null for the top of the page. */
export function heightOf(dest: readonly unknown[]): number | null {
  const kind = (dest[1] as { name?: unknown } | null)?.name;
  const at = kind === "XYZ" || kind === "FitR" ? dest[kind === "XYZ" ? 3 : 5] : kind === "FitH" || kind === "FitBH" ? dest[2] : null;
  return typeof at === "number" ? at : null;
}

/** Null if the PDF has no such place. */
export async function spotOf(doc: PDFDocumentProxy, dest: unknown): Promise<Spot | null> {
  const found = typeof dest === "string" ? await doc.getDestination(dest) : dest;
  if (!Array.isArray(found) || found.length === 0) return null;
  const index = typeof found[0] === "number" ? found[0] : await doc.getPageIndex(found[0]).catch(() => -1);
  if (index < 0 || index >= doc.numPages) return null;
  const height = heightOf(found);
  if (height === null) return { page: index + 1, y: 0 };
  const [, y] = (await doc.getPage(index + 1)).getViewport({ scale: 1 }).convertToViewportPoint(0, height);
  return { page: index + 1, y: Math.max(0, y) };
}
