import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { PdfSpot } from "../api";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { matches, tip } from "../shortcuts";
import { Icon } from "../Icon";
import { isBoolean, usePref } from "../prefs";
import { imageLayer, outlines } from "./images";
import { FindBar, useFind, type Hit } from "./FindBar";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface Props {
  /** Replaced with a new buffer whenever the PDF changes. */
  data: ArrayBuffer | null;
  /** Each file keeps its own place. */
  path: string | null;
  /** The document it comes from, if there are several. */
  name: string | null;
  /** Said while there is no PDF. */
  hint: string;
  /** Stays mounted while hidden, so zoom and scroll position survive. */
  hidden: boolean;
  /** Scrolled to and briefly highlighted whenever it is replaced. */
  spot: PdfSpot | null;
  /** Opens the search field whenever it is replaced. */
  find: object | null;
  /** Null when no file is open. */
  onFindCursor: (() => void) | null;
  /** A place was double-clicked or Ctrl+clicked, in points from the top left. */
  onSave: () => void;
  onPick: (page: number, x: number, y: number) => void;
}

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];

interface PageProps {
  doc: PDFDocumentProxy;
  index: number;
  scale: number;
  hits: Hit[];
  /** The one gone to last. */
  current: Hit | null;
  mark: PdfSpot | null;
  onMarkEnd: () => void;
  onPick: Props["onPick"];
}

function Page({ doc, index, scale, hits, current, mark, onMarkEnd, onPick }: PageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 612, height: 792 });

  useEffect(() => {
    let cancelled = false;
    let task: RenderTask | null = null;
    let observer: IntersectionObserver | null = null;

    (async () => {
      const page = await doc.getPage(index + 1);
      const el = holder.current;
      if (cancelled || !el) return;
      const base = page.getViewport({ scale: 1 });
      setSize({ width: base.width, height: base.height });

      const render = async () => {
        const ratio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * ratio });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        task = page.render({ canvas, viewport, recordImages: true });
        await task.promise;
        // Swap only once drawn, so a rebuild never flashes a blank page.
        if (cancelled) return;
        const images = imageLayer(canvas, outlines(page.imageCoordinates));
        el.replaceChildren(...(images ? [canvas, images] : [canvas]));
      };

      // Only draw pages near the viewport; a thesis can have hundreds.
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          observer?.disconnect();
          render().catch((e) => {
            if (e?.name !== "RenderingCancelledException") console.error(e);
          });
        },
        { rootMargin: "800px" },
      );
      observer.observe(el);
    })().catch((e) => !cancelled && console.error(e));

    return () => {
      cancelled = true;
      observer?.disconnect();
      task?.cancel();
    };
  }, [doc, index, scale]);

  const pick = (e: MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onPick(index + 1, (e.clientX - box.left) / scale, (e.clientY - box.top) / scale);
  };

  return (
    <div
      className="pdf-page"
      style={{ width: size.width * scale, height: size.height * scale }}
      onClick={(e) => (e.ctrlKey || e.metaKey) && pick(e)}
      onDoubleClick={(e) => !(e.ctrlKey || e.metaKey) && pick(e)}
    >
      <div ref={holder} />
      {hits.map((hit) =>
        hit.boxes.map((b, i) => (
          <div
            key={`${hit.id} ${i}`}
            className={"pdf-hit" + (hit === current ? " current" : "")}
            style={{ left: b.x * scale - 1, top: b.y * scale - 1, width: b.width * scale + 2, height: b.height * scale + 2 }}
          />
        )),
      )}
      {mark && (
        <div
          key={`${mark.x} ${mark.y}`}
          className="pdf-mark"
          style={{
            left: mark.x * scale - 4,
            top: mark.y * scale - 3,
            width: mark.width * scale + 8,
            height: mark.height * scale + 6,
          }}
          onAnimationEnd={onMarkEnd}
        />
      )}
    </div>
  );
}

/** Memoised so dragging a divider doesn't re-render every page. */
export const PdfPane = memo(function PdfPane({ data, path, name, hint, hidden, spot, find, onFindCursor, onPick, onSave }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  /** null fits the page to the pane. */
  const [fixed, setFixed] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const [dark, setDark] = usePref("pdf.dark", false, isBoolean);
  const scroller = useRef<HTMLDivElement>(null);
  const zoom = fixed ?? fit;
  const [error, setError] = useState<string | null>(null);
  const [mark, setMark] = useState<PdfSpot | null>(null);
  const goTo = useCallback((number: number, y: number) => {
    const el = scroller.current;
    const page = el?.children[number - 1];
    if (!el || !page) return;
    const top = page.getBoundingClientRect().top - el.getBoundingClientRect().top + y * zoomRef.current;
    // Leave the view alone if the place is already comfortably visible.
    if (top < 40 || top > el.clientHeight - 80) el.scrollBy({ top: top - el.clientHeight / 3 });
  }, []);
  const clearMark = useCallback(() => setMark(null), []);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    if (!spot) return;
    goTo(spot.page, spot.y);
    setMark(spot);
  }, [goTo, spot]);

  const places = useRef(new Map<string, number>());
  const shownPath = useRef<string | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  useLayoutEffect(() => {
    const [el, now] = [scroller.current, pathRef.current];
    if (!el || !doc || shownPath.current === now) return;
    shownPath.current = now;
    el.scrollTop = (now && places.current.get(now)) || 0;
  }, [doc]);

  const search = useFind(doc);
  const { current, target, open } = search;
  useEffect(() => {
    if (target) goTo(target.page, target.boxes[0].y);
  }, [goTo, target]);
  useEffect(() => {
    if (find) open();
  }, [find, open]);

  useEffect(() => {
    if (!data) {
      setDoc(null);
      return;
    }
    let stale = false;
    // pdf.js transfers the buffer to its worker, so hand it a copy.
    const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
    task.promise.then(
      (next) => {
        if (stale) return;
        setError(null);
        setDoc(next);
      },
      (e) => !stale && setError(String(e?.message ?? e)),
    );
    return () => {
      stale = true;
      // Leave time for the replacement to take over before freeing this one.
      setTimeout(() => void task.destroy(), 2000);
    };
  }, [data]);

  useEffect(() => {
    const el = scroller.current;
    if (!doc || !el) return;
    let stale = false;
    let timer = 0;
    const observer = new ResizeObserver(() => {
      // Wait for a drag to settle rather than redrawing on every step.
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const width = (await doc.getPage(1)).getViewport({ scale: 1 }).width;
        // offsetWidth ignores the scrollbar, so its appearance can't cause a loop.
        // A hidden pane has no width; keep the last fit.
        if (!stale && el.offsetWidth > 0) setFit(Math.max(0.2, (el.offsetWidth - 40) / width));
      }, 60);
    });
    observer.observe(el);
    return () => {
      stale = true;
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [doc]);

  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? ZOOMS.find((z) => z > zoom) : [...ZOOMS].reverse().find((z) => z < zoom);
    if (next) setFixed(next);
  };

  return (
    <section
      className="pdf"
      hidden={hidden}
      aria-label="PDF preview"
      onKeyDown={(e) => {
        if (!doc || !matches(e, "find")) return;
        e.preventDefault();
        open();
      }}
    >
      <div className="bar">
        <span className="grow" title={name ?? undefined}>{name && `${name.split("/").slice(-2).join("/")} · `}{doc ? `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}` : "PDF"}</span>
        {doc && (
          <button className="tool" aria-label="Search in the PDF" aria-pressed={search.shown} title={tip("Search in the PDF", "findInPdf")} onClick={search.shown ? search.close : open}>
            <Icon name="search" />
          </button>
        )}
        {doc && onFindCursor && (
          <button className="tool" aria-label="Show the cursor's line in the PDF" title={tip("Show the cursor's line in the PDF", "findCursor")} onClick={onFindCursor}>
            <Icon name="locate" />
          </button>
        )}
        {doc && (
          <button className="tool" aria-label="Save the PDF as a file" title={tip("Save the PDF as a file", "savePdf")} onClick={onSave}>
            <Icon name="save" />
          </button>
        )}
        <button
          className="tool"
          aria-label="Dark pages"
          aria-pressed={dark}
          title={dark ? "Show the pages as they print" : "Show dark pages. The PDF file stays the same."}
          onClick={() => setDark(!dark)}
        >
          <Icon name="moon" />
        </button>
        <button aria-pressed={fixed === null} onClick={() => setFixed(null)}>Fit</button>
        <button className="tool" onClick={() => step(-1)} aria-label="Zoom out"><Icon name="minus" size={14} /></button>
        <span className="zoom">{Math.round(zoom * 100)}%</span>
        <button className="tool" onClick={() => step(1)} aria-label="Zoom in"><Icon name="plus" size={14} /></button>
      </div>
      {doc && search.shown && <FindBar find={search} onClose={() => scroller.current?.focus()} />}
      {error && <p className="notice error">Can't show this PDF: {error}</p>}
      <div className={"pdf-scroll" + (dark ? " dark" : "")} ref={scroller} onScroll={(e) => shownPath.current === path && path && places.current.set(path, e.currentTarget.scrollTop)} tabIndex={0} aria-label="Pages">
        {doc ? (
          Array.from({ length: doc.numPages }, (_, i) => (
            <Page
              key={i}
              doc={doc}
              index={i}
              scale={zoom}
              hits={search.onPage(i + 1)}
              current={current}
              mark={mark?.page === i + 1 ? mark : null}
              onMarkEnd={clearMark}
              onPick={onPick}
            />
          ))
        ) : (
          <p className="empty">{hint}</p>
        )}
      </div>
    </section>
  );
});
