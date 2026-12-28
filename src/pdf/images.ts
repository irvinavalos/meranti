/** Images this large are scanned pages, which should turn dark like any other page. */
const WHOLE_PAGE = 0.8;

export type Corners = [x: number, y: number][];

/**
 * The outlines of a page's images, from what pdf.js recorded: for each, three
 * corners as fractions of the page, of which the first is next to both others.
 */
export function outlines(recorded: ArrayLike<number> | null | undefined): Corners[] {
  const found: Corners[] = [];
  for (let i = 0; recorded && i + 5 < recorded.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = Array.from({ length: 6 }, (_, k) => recorded[i + k]);
    const area = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (area > 0 && area < WHOLE_PAGE) found.push([[ax, ay], [bx, by], [bx + cx - ax, by + cy - ay], [cx, cy]]);
  }
  return found;
}

/** A copy of only the images on a drawn page, to lay over it in dark mode. Null if there are none. */
export function imageLayer(page: HTMLCanvasElement, images: Corners[]): HTMLCanvasElement | null {
  if (images.length === 0) return null;
  const layer = document.createElement("canvas");
  layer.width = page.width;
  layer.height = page.height;
  layer.className = "pdf-images";
  const ctx = layer.getContext("2d")!;
  ctx.beginPath();
  for (const corners of images) {
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x * page.width, y * page.height) : ctx.moveTo(x * page.width, y * page.height)));
    ctx.closePath();
  }
  ctx.clip();
  ctx.drawImage(page, 0, 0);
  return layer;
}
