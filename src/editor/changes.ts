// Marks beside the line numbers for what changed since the last commit.
import { RangeSet, StateEffect, StateField, Text, type Extension } from "@codemirror/state";
import { EditorView, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from "@codemirror/view";
import { lineChanges } from "../git/words";

export type Mark = "added" | "changed" | "removed";

/** The marked lines, counted from 1. "removed" is on the line below the gap, or the last one. */
export function changedLines(before: readonly string[], now: readonly string[]): [line: number, mark: Mark][] {
  const out: [number, Mark][] = [];
  for (const { fromA, toA, fromB, toB } of lineChanges([...before], [...now]) ?? []) {
    if (fromB === toB) {
      const line = Math.min(fromB + 1, now.length);
      if (out.at(-1)?.[0] !== line) out.push([line, "removed"]);
    }
    for (let i = fromB; i < toB; i++) out.push([i + 1, fromA === toA ? "added" : "changed"]);
  }
  return out;
}

class LineMark extends GutterMarker {
  constructor(readonly mark: Mark) {
    super();
    this.elementClass = `cm-change cm-change-${mark}`;
  }
  eq(other: LineMark) {
    return other.mark === this.mark;
  }
}
const MARKS = { added: new LineMark("added"), changed: new LineMark("changed"), removed: new LineMark("removed") };

const setBase = StateEffect.define<Text | null>();
const setMarks = StateEffect.define<RangeSet<GutterMarker>>();

interface Known {
  /** The file in the last commit; null if it isn't in there. */
  base: Text | null;
  marks: RangeSet<GutterMarker>;
}
const field = StateField.define<Known>({
  create: () => ({ base: null, marks: RangeSet.empty }),
  update(value, tr) {
    let { base, marks } = value;
    if (tr.docChanged) marks = marks.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setBase)) [base, marks] = [e.value, e.value ? marks : RangeSet.empty];
      else if (e.is(setMarks)) marks = e.value;
    }
    return base === value.base && marks === value.marks ? value : { base, marks };
  },
});

/** How long typing must pause before the marks are worked out again. Until then they move along. */
const DELAY = 200;

const comparing = ViewPlugin.fromClass(
  class {
    timer = 0;
    constructor(readonly view: EditorView) {
      this.schedule(0);
    }
    update(u: ViewUpdate) {
      if (u.startState.field(field).base !== u.state.field(field).base) this.schedule(0);
      else if (u.docChanged) this.schedule(DELAY);
    }
    schedule(delay: number) {
      clearTimeout(this.timer);
      if (this.view.state.field(field).base) this.timer = window.setTimeout(() => this.compare(), delay);
    }
    compare() {
      const { doc } = this.view.state;
      const { base } = this.view.state.field(field);
      if (!base) return;
      const found = base.eq(doc) ? [] : changedLines([...base.iterLines()], [...doc.iterLines()]);
      const ranges = found.map(([line, mark]) => MARKS[mark].range(doc.line(line).from));
      this.view.dispatch({ effects: setMarks.of(RangeSet.of(ranges)) });
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

/** `onClick` runs when a mark is clicked. */
export const changeMarks = (onClick: () => void): Extension => [
  field,
  comparing,
  gutter({
    class: "cm-changes",
    markers: (view) => view.state.field(field).marks,
    domEventHandlers: {
      mousedown(view, line) {
        let marked = false;
        view.state.field(field).marks.between(line.from, line.from, () => ((marked = true), false));
        if (marked) onClick();
        return marked;
      },
    },
  }),
];

/** Compare with this text from now on; null shows no marks. */
export const compareWith = (text: string | null) => setBase.of(text === null ? null : Text.of(text.split(/\r?\n/)));
