// The text of a page, invisible above its picture, so that it can be selected and copied.
import { TextLayer } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFPageProxy } from "pdfjs-dist";

/** Fits any size, as it is laid out in shares of the page and in `--total-scale-factor`. */
export async function textOf(page: PDFPageProxy): Promise<HTMLDivElement> {
  const div = document.createElement("div");
  div.className = "pdf-text";
  await new TextLayer({ textContentSource: await page.getTextContent(), container: div, viewport: page.getViewport({ scale: 1 }) }).render();
  div.style.width = div.style.height = "";
  div.append(Object.assign(document.createElement("div"), { className: "pdf-text-end" }));
  return div;
}

/** What is copied. Words divided at the end of a line stay divided, as they may have a hyphen of their own. */
export const copied = (text: string) => text.replace(/\0/g, "").normalize("NFC").replace(/[ \t]+\n/g, "\n");

/**
 * Between the lines there is nothing to select, and the selection would jump to the end of the page there. So while
 * the mouse is down, an empty element lies behind the text, and comes right after what is selected.
 */
export function steadySelection(pages: HTMLElement): () => void {
  let before: Range | null = null;
  let down = false;
  const end = () => {
    down = false;
    before = null;
    pages.classList.remove("selecting");
    for (const e of pages.querySelectorAll(".pdf-text-end")) if (e !== e.closest(".pdf-text")?.lastElementChild) e.closest(".pdf-text")?.append(e);
  };
  const start = (e: PointerEvent) => {
    if (e.button !== 0 || !(e.target as Element).closest(".pdf-text")) return;
    down = true;
    pages.classList.add("selecting");
  };
  const change = () => {
    const selection = getSelection();
    if (!down || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    const upwards = !!before && (range.compareBoundaryPoints(Range.END_TO_END, before) === 0 || range.compareBoundaryPoints(Range.START_TO_END, before) === 0);
    const at = upwards ? range.startContainer : range.endContainer;
    let last = at instanceof Text ? at.parentElement : (at as Element);
    const text = last?.closest(".pdf-text");
    // At the very start of a piece, the one before it is the last that is selected.
    if (!upwards && range.endOffset === 0 && last?.previousElementSibling) last = last.previousElementSibling;
    const mark = text?.querySelector(".pdf-text-end");
    if (text && mark && last && last !== text && last !== mark && last.parentElement) last.parentElement.insertBefore(mark, upwards ? last : last.nextSibling);
    before = range.cloneRange();
  };
  const copy = (e: ClipboardEvent) => {
    const text = getSelection()?.toString();
    if (!text) return;
    e.clipboardData?.setData("text/plain", copied(text));
    e.preventDefault();
  };
  pages.addEventListener("pointerdown", start);
  pages.addEventListener("copy", copy);
  document.addEventListener("selectionchange", change);
  addEventListener("pointerup", end);
  addEventListener("blur", end);
  return () => {
    pages.removeEventListener("pointerdown", start);
    pages.removeEventListener("copy", copy);
    document.removeEventListener("selectionchange", change);
    removeEventListener("pointerup", end);
    removeEventListener("blur", end);
  };
}
