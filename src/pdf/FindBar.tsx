import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Icon } from "../Icon";
import { findOn, readPage, type Box, type PageText } from "./find";

export interface Hit {
  id: string;
  /** Counted from 1. */
  page: number;
  boxes: Box[];
}

const texts = new WeakMap<PDFDocumentProxy, Map<number, Promise<PageText>>>();

/** Read once for each page of a document. */
function textOf(doc: PDFDocumentProxy, number: number): Promise<PageText> {
  let pages = texts.get(doc);
  if (!pages) texts.set(doc, (pages = new Map()));
  let text = pages.get(number);
  if (!text) {
    text = (async () => {
      const page = await doc.getPage(number);
      const view = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      return readPage(
        items.flatMap((item) => {
          if (!("str" in item)) return [];
          const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
          const height = item.height || Math.hypot(item.transform[2], item.transform[3]);
          // The place is that of the baseline; some of the letters go below it.
          return [{ str: item.str, x, y: y - height * 0.85, width: item.width, height: height * 1.1, ends: item.hasEOL }];
        }),
      );
    })();
    pages.set(number, text);
  }
  return text;
}

/** How many pages are read before what was found so far is shown. */
const BATCH = 25;
const DELAY = 150;
const NONE: Hit[] = [];

export function useFind(doc: PDFDocumentProxy | null) {
  const [shown, setShown] = useState(false);
  /** Replaced to put the cursor in the field again. */
  const [asked, setAsked] = useState({});
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>(NONE);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  /** Whether the pages should move to the current match; not when only the PDF was built again. */
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    if (!doc || !shown || !query.trim()) {
      setHits(NONE);
      setBusy(false);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      setBusy(true);
      const found: Hit[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const boxes = findOn(await textOf(doc, n), query);
        if (stale) return;
        found.push(...boxes.map((b, i) => ({ id: `${n}.${i}`, page: n, boxes: b })));
        if (n % BATCH === 0 || n === doc.numPages) setHits([...found]);
      }
      setBusy(false);
    }, DELAY);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [doc, query, shown]);

  useEffect(() => setMoved(false), [doc]);

  const pages = useMemo(() => {
    const by = new Map<number, Hit[]>();
    for (const h of hits) by.set(h.page, [...(by.get(h.page) ?? []), h]);
    return by;
  }, [hits]);
  const place = hits.length ? Math.min(at, hits.length - 1) : 0;

  const open = useCallback(() => {
    setShown(true);
    setAsked({});
  }, []);
  const close = useCallback(() => setShown(false), []);
  return {
    shown, open, close, asked, query, busy,
    search: (next: string) => (setQuery(next), setAt(0), setMoved(true)),
    step: (by: 1 | -1) => (setMoved(true), hits.length > 0 && setAt((place + by + hits.length) % hits.length)),
    count: hits.length,
    place,
    current: hits[place] ?? null,
    /** Where the pages should go. */
    target: moved ? hits[place] ?? null : null,
    onPage: (number: number) => pages.get(number) ?? NONE,
  };
}

export function FindBar({ find, onClose }: { find: ReturnType<typeof useFind>; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current!.focus();
    input.current!.select();
  }, [find.asked]);
  const close = () => {
    find.close();
    onClose();
  };
  return (
    <div className="find-bar" role="search" onKeyDown={(e) => e.key === "Escape" && close()}>
      <input
        ref={input}
        aria-label="Search in the PDF"
        placeholder="Search in the PDF"
        value={find.query}
        onChange={(e) => find.search(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && find.step(e.shiftKey ? -1 : 1)}
      />
      <span className="note" role="status">
        {find.count > 0 ? `${find.place + 1} of ${find.count}${find.busy ? "…" : ""}` : find.query.trim() ? (find.busy ? "Searching…" : "Not found") : ""}
      </span>
      <button className="tool" aria-label="Previous match" title="Previous match (Shift+Enter)" onClick={() => find.step(-1)}><Icon name="up" size={14} /></button>
      <button className="tool" aria-label="Next match" title="Next match (Enter)" onClick={() => find.step(1)}><Icon name="down" size={14} /></button>
      <button className="tool" aria-label="Close the search" onClick={close}><Icon name="close" size={13} /></button>
    </div>
  );
}
