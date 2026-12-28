import { memo, useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface Props {
  /** Replaced with a new buffer whenever the PDF changes. */
  data: ArrayBuffer | null;
  /** Stays mounted while hidden, so zoom and scroll position survive. */
  hidden: boolean;
}

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];

function Page({ doc, index, scale }: { doc: PDFDocumentProxy; index: number; scale: number }) {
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
        task = page.render({ canvas, viewport });
        await task.promise;
        // Swap only once drawn, so a rebuild never flashes a blank page.
        if (!cancelled) el.replaceChildren(canvas);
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

  return (
    <div
      ref={holder}
      className="pdf-page"
      style={{ width: size.width * scale, height: size.height * scale }}
    />
  );
}

/** Memoised so dragging a divider doesn't re-render every page. */
export const PdfPane = memo(function PdfPane({ data, hidden }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  /** null fits the page to the pane. */
  const [fixed, setFixed] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const zoom = fixed ?? fit;
  const [error, setError] = useState<string | null>(null);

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
    <section className="pdf" hidden={hidden} aria-label="PDF preview">
      <div className="bar">
        <span className="grow">{doc ? `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}` : "PDF"}</span>
        <button aria-pressed={fixed === null} onClick={() => setFixed(null)}>Fit</button>
        <button onClick={() => step(-1)} aria-label="Zoom out">−</button>
        <span className="zoom">{Math.round(zoom * 100)}%</span>
        <button onClick={() => step(1)} aria-label="Zoom in">+</button>
      </div>
      {error && <p className="notice error">Can't show this PDF: {error}</p>}
      <div className="pdf-scroll" ref={scroller}>
        {doc ? (
          Array.from({ length: doc.numPages }, (_, i) => <Page key={i} doc={doc} index={i} scale={zoom} />)
        ) : (
          <p className="empty">Your PDF appears here after compiling.</p>
        )}
      </div>
    </section>
  );
});
