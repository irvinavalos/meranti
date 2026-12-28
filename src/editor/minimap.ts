// A small picture of the whole file beside the text; a click or a drag scrolls.
import type { Text } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

const WIDTH = 84;
/** Height of a row, and of the text in it. */
const ROW = 3;
const INK = 2;
/** Narrower editors need all their room. */
const NARROWEST = 420;
/** Columns if lines don't wrap. */
const UNWRAPPED = 100;

/** Where each line starts, counted in rows, and at the end the number of rows. Long lines take several, as in the text. */
export function rowsOf(doc: Text, columns: number) {
  const starts = new Uint32Array(doc.lines + 1);
  let row = 0;
  let n = 0;
  for (const text of doc.iterLines()) {
    starts[n++] = row;
    row += Math.max(1, Math.ceil(text.length / columns));
  }
  starts[n] = row;
  return starts;
}

/** The line, counted from 0, that a row belongs to. */
export function lineOfRow(starts: Uint32Array, row: number): number {
  let [low, high] = [0, starts.length - 2];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= row) low = middle;
    else high = middle - 1;
  }
  return low;
}

type Ink = "plain" | "command" | "heading" | "comment";
const PIECE = /%.*|\\[A-Za-z@]+\*?|[^\s\\%]+|\\./g;
const HEADING = /^\s*\\(part|chapter|(sub){0,2}section)\b/;

/** What to paint of a line: from one column to another. */
export function piecesOf(line: string): { from: number; to: number; ink: Ink }[] {
  const heading = HEADING.test(line);
  return Array.from(line.matchAll(PIECE), (m) => ({
    from: m.index,
    to: m.index + m[0].length,
    ink: m[0][0] === "%" ? "comment" : heading ? "heading" : /^\\[A-Za-z@]/.test(m[0]) ? "command" : "plain",
  }));
}

const maps = new Set<Minimap>();
/** Call after a change of colours. */
export const redrawMinimaps = () => maps.forEach((m) => m.soon());

class Minimap {
  private dom = document.createElement("div");
  private canvas = this.dom.appendChild(document.createElement("canvas"));
  private slider = this.dom.appendChild(document.createElement("div"));
  /** Hidden, to find out the theme's colours. */
  private inks = {} as Record<Ink, HTMLElement>;
  private rows = new Uint32Array([0, 0]);
  private rowsFor: { doc: Text; columns: number } | null = null;
  private frame = 0;
  private dark = matchMedia("(prefers-color-scheme: dark)");
  private size = new ResizeObserver(() => this.soon());

  constructor(private view: EditorView) {
    this.dom.className = "cm-minimap";
    this.dom.setAttribute("aria-hidden", "true");
    this.slider.className = "cm-minimap-shown";
    for (const ink of ["plain", "command", "heading", "comment"] as const) {
      this.inks[ink] = this.dom.appendChild(document.createElement("i"));
      this.inks[ink].className = `cm-minimap-${ink}`;
    }
    view.dom.append(this.dom);
    this.dom.addEventListener("mousedown", this.press);
    view.scrollDOM.addEventListener("scroll", this.soon, { passive: true });
    this.size.observe(view.scrollDOM);
    this.dark.addEventListener("change", this.soon);
    maps.add(this);
    this.soon();
  }

  update(u: ViewUpdate) {
    if (u.docChanged || u.geometryChanged) this.soon();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    maps.delete(this);
    this.size.disconnect();
    this.dark.removeEventListener("change", this.soon);
    this.view.scrollDOM.removeEventListener("scroll", this.soon);
    this.view.dom.classList.remove("cm-with-minimap");
    this.dom.remove();
  }

  soon = () => {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  };

  /** What is where, in pixels from the top of the picture. */
  private measure() {
    const { scrollTop, scrollHeight, clientHeight } = this.view.scrollDOM;
    const total = this.rows[this.rows.length - 1] * ROW;
    const most = Math.max(0, scrollHeight - clientHeight);
    const yOf = (height: number) => {
      const block = this.view.lineBlockAtHeight(height);
      const line = this.view.state.doc.lineAt(block.from).number - 1;
      const last = this.view.state.doc.lineAt(block.to).number;
      const inside = block.height ? Math.min(1, Math.max(0, (height - block.top) / block.height)) : 0;
      return (this.rows[line] + inside * (this.rows[last] - this.rows[line])) * ROW;
    };
    const padding = this.view.documentPadding.top;
    const [top, bottom] = [yOf(scrollTop - padding), yOf(scrollTop + clientHeight - padding)];
    // A long file moves past as the text scrolls.
    const past = most && total > clientHeight ? Math.round((scrollTop / most) * (total - clientHeight)) : 0;
    return { total, most, past, top: top - past, bottom: bottom - past, height: clientHeight };
  }

  private draw() {
    const { view, canvas } = this;
    const shown = view.dom.clientWidth >= NARROWEST;
    view.dom.classList.toggle("cm-with-minimap", shown);
    this.dom.hidden = !shown;
    if (!shown || !view.scrollDOM.clientHeight) return;
    const { doc } = view.state;
    const columns = view.lineWrapping ? Math.max(20, Math.floor(view.contentDOM.clientWidth / view.defaultCharacterWidth)) : UNWRAPPED;
    if (this.rowsFor?.doc !== doc || this.rowsFor.columns !== columns) {
      this.rows = rowsOf(doc, columns);
      this.rowsFor = { doc, columns };
    }
    const at = this.measure();
    const scale = window.devicePixelRatio || 1;
    this.dom.style.top = `${view.scrollDOM.offsetTop}px`;
    this.dom.style.height = canvas.style.height = `${at.height}px`;
    canvas.width = WIDTH * scale;
    canvas.height = at.height * scale;
    const paint = canvas.getContext("2d")!;
    paint.scale(scale, scale);
    const colours = Object.fromEntries(Object.entries(this.inks).map(([ink, el]) => [ink, getComputedStyle(el).color])) as Record<Ink, string>;
    const step = (WIDTH - 8) / columns;
    const end = at.past + at.height;
    for (let n = lineOfRow(this.rows, Math.floor(at.past / ROW)); n < doc.lines && this.rows[n] * ROW < end; n++) {
      for (const { from, to, ink } of piecesOf(doc.line(n + 1).text)) {
        paint.fillStyle = colours[ink];
        // A piece may go on in the next row.
        for (let c = from; c < to; ) {
          const row = Math.floor(c / columns);
          const stop = Math.min(to, (row + 1) * columns);
          // Without wrapping, what is beyond the edge isn't drawn.
          if (!view.lineWrapping && row > 0) break;
          paint.fillRect(4 + (c % columns) * step, (this.rows[n] + row) * ROW - at.past, (stop - c) * step, ink === "heading" ? ROW : INK);
          c = stop;
        }
      }
    }
    this.slider.style.top = `${at.top}px`;
    this.slider.style.height = `${Math.max(12, at.bottom - at.top)}px`;
  }

  private press = (e: MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const { scrollDOM } = this.view;
    const y = e.clientY - this.dom.getBoundingClientRect().top;
    let at = this.measure();
    if (y < at.top || y > at.bottom) {
      const line = lineOfRow(this.rows, Math.floor((y + at.past) / ROW));
      this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.doc.line(line + 1).from, { y: "center" }) });
      at = this.measure();
    }
    const [from, room] = [e.clientY, Math.max(1, Math.min(at.total, at.height) - (at.bottom - at.top))];
    let start: number | null = null;
    const move = (e: MouseEvent) => {
      // After the jump above, which CodeMirror does a moment later.
      start ??= scrollDOM.scrollTop;
      scrollDOM.scrollTop = start + ((e.clientY - from) / room) * at.most;
    };
    const stop = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", stop);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", stop);
  };
}

export const minimap = [
  ViewPlugin.fromClass(Minimap),
  EditorView.theme({
    "&.cm-with-minimap .cm-scroller": { marginRight: `${WIDTH}px` },
    ".cm-minimap": { position: "absolute", right: "0", width: `${WIDTH}px`, overflow: "hidden", cursor: "default" },
    ".cm-minimap canvas": { display: "block", width: `${WIDTH}px` },
    ".cm-minimap-shown": { position: "absolute", left: "0", right: "2px", backgroundColor: "var(--active)", borderRadius: "var(--r-s)" },
    ".cm-minimap:hover .cm-minimap-shown": { backgroundColor: "color-mix(in srgb, var(--strong) 17%, transparent)" },
    ".cm-minimap i": { display: "none" },
    ".cm-minimap-plain": { color: "color-mix(in srgb, var(--text) 38%, transparent)" },
    ".cm-minimap-command": { color: "color-mix(in srgb, var(--syn-command) 60%, transparent)" },
    ".cm-minimap-heading": { color: "var(--strong)" },
    ".cm-minimap-comment": { color: "color-mix(in srgb, var(--faint) 45%, transparent)" },
  }),
];
