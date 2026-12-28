import { EditorState, Prec, StateEffect, StateField, Text, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, highlightSpecialChars, type DecorationSet } from "@codemirror/view";
import { mergeSetup, readOnlySetup } from "../editor/setup";
import { wordDiff } from "../git/words";
import type { Segment, Versions } from "./chunks";
import { decide, openConflicts, progress, progressField, type Decision, type Progress } from "./result";
import { matches, tip, type ShortcutId } from "../shortcuts";

/** Height of the choices above a conflict, which take two rows in a narrow pane. The same is in styles.css. */
const BAR = { wide: 30, narrow: 54 };
/** Width of a pane from which they fit in one row. */
const WIDE = 290;

const theme = EditorView.theme({
  // One scrollbar for all three, around them.
  "&": { height: "auto !important" },
  "& .cm-scroller": { overflow: "visible !important" },
  "& .cm-gutters": { minWidth: "40px", justifyContent: "flex-end" },
  "& .merge-change": { backgroundColor: "var(--diff-new-line)" },
  "& .merge-change .merge-word": { backgroundColor: "var(--diff-new)", borderRadius: "2px" },
  "& .merge-open": { backgroundColor: "var(--diff-old-line)" },
  "& .merge-open .merge-word": { backgroundColor: "var(--diff-old)", borderRadius: "2px" },
  "& .merge-settled": { backgroundColor: "var(--panel)" },
  "& .merge-settled .merge-word": { backgroundColor: "var(--border)", borderRadius: "2px" },
});

/** Empty space that keeps the panes level, in the colour of the change it belongs to. */
class Pad extends WidgetType {
  constructor(readonly height: number, readonly look: string) {
    super();
  }
  eq(other: Pad) {
    return this.height === other.height && this.look === other.look;
  }
  toDOM() {
    const el = document.createElement("div");
    this.updateDOM(el);
    return el;
  }
  updateDOM(el: HTMLElement) {
    el.className = this.look;
    el.style.height = `${this.height}px`;
    return true;
  }
  get estimatedHeight() {
    return this.height;
  }
}

/** The order of space and choices that are between the same two lines. */
const enum Order {
  PadBefore = 1,
  Bar,
  PadAfter,
}

/** Between two lines: before `line`, or after the text if there is no such line. */
function between(doc: Text, line: number, widget: WidgetType, order: Order): Range<Decoration> {
  const last = line >= doc.lines;
  return Decoration.widget({ widget, block: true, side: last ? order : order - 10 }).range(last ? doc.length : doc.line(line + 1).from);
}

const setPads = StateEffect.define<DecorationSet>();
const pads = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setPads)) return e.value;
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

type Side = "yours" | "theirs";

/** The colour of a segment in a pane; empty where nothing happened. */
function look(s: Segment, decision: Decision | null, pane: Side | "result"): string {
  if (s.kind === "same") return "";
  if (s.kind === "conflict") return decision === null ? "merge-open" : "merge-settled";
  return pane === "result" || s.kind === "both" || s.kind === pane ? "merge-change" : "";
}

const lineLooks = new Map<string, Decoration>();
function paint(doc: Text, from: number, to: number, cls: string): Range<Decoration>[] {
  if (!cls) return [];
  let deco = lineLooks.get(cls);
  if (!deco) lineLooks.set(cls, (deco = Decoration.line({ class: cls })));
  const out = [];
  for (let line = from; line < to; line++) out.push(deco.range(doc.line(line + 1).from));
  return out;
}

const word = Decoration.mark({ class: "merge-word" });

/** Words that differ from the base, or from the other side if both added something. */
function changedWords(v: Versions, segments: readonly Segment[], side: Side, doc: Text): Range<Decoration>[] {
  const other = side === "yours" ? "theirs" : "yours";
  return segments.flatMap((s) => {
    if (!look(s, null, side) || s[side][0] === s[side][1]) return [];
    const added = s.kind === "conflict" && s.base[0] === s.base[1];
    const old = added ? v[other].slice(...s[other]) : v.base.slice(...s.base);
    const start = doc.line(s[side][0] + 1).from;
    return wordDiff(old.join("\n"), v[side].slice(...s[side]).join("\n"))
      .filter((c) => c.toB > c.fromB)
      .map((c) => word.range(start + c.fromB, start + c.toB));
  });
}

const setDecisions = StateEffect.define<Progress["decisions"]>();

function sideState(path: string, v: Versions, side: Side, now: Progress): EditorState {
  const doc = Text.of(v[side]);
  const words = Decoration.set(changedWords(v, now.segments, side, doc), true);
  const draw = (decisions: Progress["decisions"]) =>
    Decoration.set(now.segments.flatMap((s, i) => paint(doc, ...s[side], look(s, decisions[i], side))));
  const lines = StateField.define<DecorationSet>({
    create: () => draw(now.decisions),
    update(value, tr) {
      for (const e of tr.effects) if (e.is(setDecisions)) return draw(e.value);
      return value;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return EditorState.create({
    doc,
    extensions: [readOnlySetup(path), highlightSpecialChars(), theme, lines, pads, EditorView.decorations.of(words)],
  });
}

export interface Names {
  yours: string;
  theirs: string;
}

const CHOICE_KEYS = ["choice1", "choice2", "choice3", "choice4"] as const satisfies ShortcutId[];
/** In the order of CHOICE_KEYS. */
const CHOICES: { decision: Decision; label: string; title: (n: Names) => string }[] = [
  { decision: "yours", label: "Yours", title: (n) => `Use the version of ${n.yours}` },
  { decision: "theirs", label: "Theirs", title: (n) => `Use the version of ${n.theirs}` },
  { decision: "both", label: "Both", title: () => "Use yours, then theirs" },
  { decision: "edited", label: "As it is", title: () => "Keep the text below, with any edits you made" },
];

/** The choices above a conflict. */
class Bar extends WidgetType {
  constructor(
    readonly segment: number,
    readonly number: number,
    readonly count: number,
    readonly decision: Decision | null,
    readonly names: Names,
    readonly choose: (segment: number, d: Decision) => void,
  ) {
    super();
  }
  eq(o: Bar) {
    return this.segment === o.segment && this.number === o.number && this.count === o.count && this.decision === o.decision;
  }
  toDOM() {
    const el = document.createElement("div");
    el.className = `merge-bar ${this.decision === null ? "merge-open" : "merge-settled"}`;
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", `Conflict ${this.number} of ${this.count}`);
    const label = document.createElement("span");
    label.textContent = this.decision === null ? `${this.number}/${this.count}` : "✓";
    label.title = `Conflict ${this.number} of ${this.count}`;
    el.append(label);
    CHOICES.forEach(({ decision, label, title }, i) => {
      const button = document.createElement("button");
      button.textContent = label;
      button.title = tip(title(this.names), CHOICE_KEYS[i]);
      button.setAttribute("aria-pressed", String(this.decision === decision));
      button.onclick = () => this.choose(this.segment, decision);
      el.append(button);
    });
    return el;
  }
  get estimatedHeight() {
    return BAR.wide;
  }
  ignoreEvent() {
    return true;
  }
}

export interface Start {
  doc: Text;
  progress: Progress;
}

/** Yours, the result and theirs, in one scrolling element and kept level. */
export class MergePanes {
  readonly result: EditorView;
  private readonly sides: Record<Side, EditorView>;
  private frame = 0;
  /** How often in a row levelling the panes only led to doing it again. */
  private passes = 0;
  private readonly resize = new ResizeObserver(() => {
    this.scroller.classList.toggle("narrow", this.scroller.clientWidth / 3 < WIDE);
    this.level();
  });

  constructor(
    private readonly scroller: HTMLElement,
    path: string,
    private readonly v: Versions,
    { doc, progress: now }: Start,
    names: Names,
    /** The result or the decisions changed. */
    private readonly onChange: () => void,
  ) {
    const bars = (state: EditorState) => {
      const { segments, starts, decisions } = state.field(progressField);
      const conflicts = segments.flatMap((s, i) => (s.kind === "conflict" ? [i] : []));
      return Decoration.set(
        [
          ...conflicts.map((i, n) =>
            between(state.doc, starts[i], new Bar(i, n + 1, conflicts.length, decisions[i], names, this.choose), Order.Bar),
          ),
          ...segments.flatMap((s, i) => paint(state.doc, starts[i], starts[i + 1], look(s, decisions[i], "result"))),
        ],
        true,
      );
    };
    const extensions: Extension = [
      Prec.high(
        EditorView.domEventHandlers({
          keydown: (e) => {
            const at = CHOICE_KEYS.findIndex((id) => matches(e, id));
            return at >= 0 && this.chooseHere(CHOICES[at].decision);
          },
        }),
      ),
      mergeSetup(path),
      highlightSpecialChars(),
      theme,
      progress(now),
      EditorView.decorations.compute(["doc", progressField], bars),
      pads,
      EditorView.contentAttributes.of({ "aria-label": "Result" }),
    ];
    const listen = EditorView.updateListener.of((u) => {
      const before = u.startState.field(progressField, false);
      const after = u.state.field(progressField, false);
      if (after && before !== after) {
        if (before?.decisions !== after.decisions)
          for (const side of [this.sides.yours, this.sides.theirs]) side.dispatch({ effects: setDecisions.of(after.decisions) });
        this.onChange();
      }
      if (u.docChanged || u.geometryChanged || u.viewportChanged || before !== after) {
        // Space added to a line out of sight makes its height an estimate again, so
        // one pass isn't always enough. It settles soon; the limit is a safeguard.
        const own = u.transactions.some((tr) => tr.effects.some((e) => e.is(setPads)));
        this.passes = own ? this.passes + 1 : 0;
        if (this.passes < 30) this.level();
      }
    });
    const make = (state: EditorState, label: string) => {
      const parent = document.createElement("div");
      parent.className = "merge-pane";
      scroller.append(parent);
      const view = new EditorView({ state: state.update({ effects: StateEffect.appendConfig.of(listen) }).state, parent });
      if (label) view.contentDOM.setAttribute("aria-label", label);
      return view;
    };
    const yours = make(sideState(path, v, "yours", now), "");
    this.result = make(EditorState.create({ doc, extensions }), "");
    const theirs = make(sideState(path, v, "theirs", now), "");
    this.sides = { yours, theirs };
    this.resize.observe(scroller);
    this.level();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    for (const view of [this.sides.yours, this.result, this.sides.theirs]) view.destroy();
    this.scroller.replaceChildren();
  }

  get progress(): Progress {
    return this.result.state.field(progressField);
  }

  private readonly choose = (segment: number, d: Decision) => {
    this.result.dispatch(decide(this.result.state, this.v, segment, d));
  };

  /** Settle the conflict the cursor is in. */
  private chooseHere(d: Decision): boolean {
    const { segments, starts } = this.progress;
    const line = this.result.state.doc.lineAt(this.result.state.selection.main.head).number - 1;
    // An empty conflict has no line of its own; the cursor is then on the next one.
    const at = segments.findIndex(
      (s, i) => s.kind === "conflict" && line >= starts[i] && line < Math.max(starts[i + 1], starts[i] + 1),
    );
    if (at >= 0) this.choose(at, d);
    return true;
  }

  /** Go to the next (1) or previous (-1) open conflict from the cursor, or around the end. */
  jump(direction: 1 | -1, first = false) {
    const { starts } = this.progress;
    const open = openConflicts(this.progress);
    if (open.length === 0) return;
    const { doc, selection } = this.result.state;
    const here = doc.lineAt(selection.main.head).number - 1;
    const ahead = first ? open : open.filter((i) => (direction === 1 ? starts[i] > here : starts[i] < here));
    const next = direction === 1 ? (ahead[0] ?? open[0]) : (ahead[ahead.length - 1] ?? open[open.length - 1]);
    const anchor = doc.line(Math.min(starts[next] + 1, doc.lines)).from;
    this.result.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
    this.result.focus();
  }

  /** Make equal segments start at equal heights, once things have settled. */
  private level() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      if (this.scroller.clientWidth === 0) return;
      const barHeight = this.scroller.classList.contains("narrow") ? BAR.narrow : BAR.wide;
      const now = this.progress;
      const panes = [
        { view: this.sides.yours, name: "yours" as const },
        { view: this.result, name: "result" as const },
        { view: this.sides.theirs, name: "theirs" as const },
      ];
      const first = panes.map(({ view }) => view.state.doc.lineAt(view.viewport.from).number - 1);
      interface Unit {
        segment: number;
        /** First line and the line after the last, in each pane. */
        lines: [number, number][];
        bar: boolean;
      }
      const units: Unit[] = [];
      now.segments.forEach((s, i) => {
        const lines = [s.yours, [now.starts[i], now.starts[i + 1]] as const, s.theirs];
        const count = lines[0][1] - lines[0][0];
        const add = (from: number, to: number) =>
          units.push({ segment: i, lines: lines.map(([start, end]) => [start + from, to === count ? end : start + to]), bar: s.kind === "conflict" });
        // Heights out of sight are estimates, so unchanged lines that are partly in
        // sight are made level again where all panes have begun to be drawn.
        const drawn = Math.max(...lines.map(([start], p) => first[p] - start));
        const level = s.kind === "same" && lines.every(([from, to]) => to - from === count);
        if (level && drawn > 0 && drawn < count) {
          add(0, drawn);
          add(drawn, count);
        } else add(0, count);
      });

      const heights = panes.map(({ view }, p) => {
        const { doc } = view.state;
        // Where the text itself would be, without our own widgets.
        const placed: [number, number][] = [];
        view.state.field(pads).between(0, doc.length, (from, _to, deco) => {
          const end = (deco.spec.side as number) > 0;
          placed.push([end ? doc.lines : doc.lineAt(from).number - 1, (deco.spec.widget as Pad).height]);
        });
        if (p === 1) for (const u of units) if (u.bar) placed.push([u.lines[1][0], barHeight]);
        placed.sort((a, b) => a[0] - b[0]);
        let [next, sum] = [0, 0];
        const top = (line: number) => {
          const last = line >= doc.lines;
          while (next < placed.length && (last || placed[next][0] < line)) sum += placed[next++][1];
          return (last ? view.lineBlockAt(doc.length).bottom : view.lineBlockAt(doc.line(line + 1).from).top) - sum;
        };
        return units.map((u) => {
          const from = top(u.lines[p][0]);
          return top(u.lines[p][1]) - from + (p === 1 && u.bar ? barHeight : 0);
        });
      });

      panes.forEach(({ view, name }, p) => {
        const { doc } = view.state;
        const next: Range<Decoration>[] = [];
        units.forEach((u, i) => {
          // Also if there is nothing to fill: a widget splits CodeMirror's estimates, so
          // one that comes and goes would change what it is meant to correct.
          const height = Math.round((Math.max(...heights.map((h) => h[i])) - heights[p][i]) * 100) / 100;
          const [from, to] = u.lines[p];
          const pad = new Pad(height, look(now.segments[u.segment], now.decisions[u.segment], name));
          next.push(between(doc, to, pad, from === to ? Order.PadAfter : Order.PadBefore));
        });
        const set = Decoration.set(next, true);
        if (!samePads(set, view.state.field(pads))) view.dispatch({ effects: setPads.of(set) });
      });
    });
  }
}

function samePads(a: DecorationSet, b: DecorationSet): boolean {
  if (a.size !== b.size) return false;
  const [i, j] = [a.iter(), b.iter()];
  for (; i.value && j.value; i.next(), j.next()) {
    const [x, y] = [i.value.spec, j.value.spec];
    if (i.from !== j.from || x.side !== y.side || x.widget.look !== y.widget.look) return false;
    if (Math.abs(x.widget.height - y.widget.height) > 0.2) return false;
  }
  return true;
}
