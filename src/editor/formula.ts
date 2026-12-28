// Shows the formula at the cursor as it will look, in a box above it.
import { StateField, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, repositionTooltips, showTooltip, type Tooltip, type TooltipView } from "@codemirror/view";
import { formulaAt, macrosIn, type Formula } from "./maths";

/** Reads the files that may define commands. */
let read: () => Promise<string[]> = async () => [];
/** What they define; null if they may have changed. */
let macros: Promise<Record<string, string>> | null = null;

/** Call again when files changed. */
export function setDefinitions(from: typeof read) {
  read = from;
  macros = null;
}

const load = () => (macros ??= read().then((texts) => Object.assign({}, ...texts.map(macrosIn))));
/** Large, and only for this. */
const katex = () => Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([k]) => k.default);

function draw(view: EditorView): TooltipView {
  const dom = document.createElement("div");
  dom.className = "cm-formula";
  dom.setAttribute("aria-hidden", "true"); // The text is right there.
  let shown: Formula | null = null;
  let round = 0;
  const show = async (formula: Formula | null) => {
    if (!formula || (formula.tex === shown?.tex && formula.display === shown.display)) return;
    shown = formula;
    const mine = ++round;
    try {
      const [k, theirs] = await Promise.all([katex(), load()]);
      if (mine !== round) return;
      const html = k.renderToString(formula.tex, { displayMode: formula.display, macros: { ...theirs, ...macrosIn(view.state.doc.toString()) }, strict: "ignore" });
      dom.innerHTML = html;
      dom.classList.remove("old");
    } catch (e) {
      if (mine !== round) return;
      // While typing, the last one that was right stays.
      if (dom.childElementCount > 0) dom.classList.add("old");
      else dom.textContent = String(e).replace(/^.*KaTeX parse error: /, "Can't be shown: ");
    }
    // It was placed before it had its size, and the fonts may change that again.
    repositionTooltips(view);
    void document.fonts.ready.then(() => mine === round && repositionTooltips(view));
  };
  void show(view.state.field(field).formula);
  return { dom, update: (u) => void (u.docChanged || u.selectionSet ? show(u.state.field(field).formula) : null) };
}

interface Shown {
  formula: Formula | null;
  tooltip: Tooltip | null;
}

/** Characters on each side of the cursor. No formula is this long, and files can be. */
const REACH = 20_000;

function find({ doc, selection: { main, ranges } }: EditorState): Shown {
  if (!main.empty || ranges.length > 1) return { formula: null, tooltip: null };
  const start = doc.lineAt(Math.max(0, main.head - REACH)).from;
  const text = doc.sliceString(start, Math.min(doc.length, main.head + REACH), "\n");
  const found = formulaAt(text, main.head - start);
  const formula = found && { ...found, from: found.from + start, to: found.to + start };
  // The same function every time, so that the box stays while typing.
  return { formula, tooltip: formula && { pos: formula.from, above: true, create: draw } };
}

const field: StateField<Shown> = StateField.define<Shown>({
  create: find,
  update: (old, tr) => (tr.docChanged || tr.selection ? find(tr.state) : old),
  provide: (f) => showTooltip.from(f, (s) => s.tooltip),
});

export const formulas: Extension = field;
