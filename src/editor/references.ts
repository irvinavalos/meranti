// Marks references to nothing and labels nothing refers to. Which those are is found in Rust (references.rs).
import { StateEffect, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, hoverTooltip, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { ReferenceMark } from "../api";

/** How long typing must pause before the text is checked again. */
const DELAY = 700;

/** Asks about the file in the editor; null while references aren't checked. */
let ask: (() => Promise<ReferenceMark[]>) | null = null;
const live = new Set<Checker>();

/** Call again when other files changed. */
export function setReferences(next: typeof ask) {
  ask = next;
  for (const checker of live) void checker.check();
}

const redraw = StateEffect.define<null>();
const SAYS = {
  label: "There is no such label in the project.",
  cite: "There is no such entry in the bibliography.",
  unused: "Nothing refers to this label.",
};
const marks = {
  label: Decoration.mark({ class: "cm-missing", what: "label" }),
  cite: Decoration.mark({ class: "cm-missing", what: "cite" }),
  unused: Decoration.mark({ class: "cm-unused", what: "unused" }),
};

class Checker {
  marks: DecorationSet = Decoration.none;
  private timer = 0;
  private typing = false;
  private round = 0;

  constructor(private view: EditorView) {
    live.add(this);
    this.later(0);
  }

  update(u: ViewUpdate) {
    if (u.docChanged) {
      this.marks = this.marks.map(u.changes);
      this.typing = u.transactions.some((t) => t.isUserEvent("input") || t.isUserEvent("delete"));
      this.later(DELAY);
    } else if (u.selectionSet && this.typing) {
      this.typing = false;
      this.later(DELAY);
    }
  }

  destroy() {
    live.delete(this);
    clearTimeout(this.timer);
    this.round++;
  }

  private later(delay: number) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.check(), delay);
  }

  async check() {
    const round = ++this.round;
    const { doc } = this.view.state;
    let found: ReferenceMark[] = [];
    if (ask) {
      try {
        found = await ask();
      } catch (e) {
        return console.error(e);
      }
      // An edit has started a check of its own.
      if (round !== this.round || doc !== this.view.state.doc) return;
      const at = this.view.state.selection.main.head;
      // One being typed isn't finished.
      found = found.filter((m) => m.from < m.to && m.to <= doc.length && !(this.typing && at >= m.from && at <= m.to));
    }
    if (found.length === 0 && this.marks.size === 0) return;
    this.marks = Decoration.set(found.map((m) => marks[m.what].range(m.from, m.to)));
    this.view.dispatch({ effects: redraw.of(null) });
  }
}

const plugin = ViewPlugin.fromClass(Checker, { decorations: (c) => c.marks });

export const references: Extension = [
  plugin,
  hoverTooltip((view, pos) => {
    let what: keyof typeof SAYS | null = null;
    let start = pos;
    view.plugin(plugin)?.marks.between(pos, pos, (from, _, mark) => {
      what = mark.spec.what;
      start = from;
    });
    if (!what) return null;
    const text = SAYS[what];
    return {
      pos: start,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "cm-about";
        dom.textContent = text;
        return { dom };
      },
    };
  }),
];
