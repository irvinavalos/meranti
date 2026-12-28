import { invertedEffects } from "@codemirror/commands";
import { EditorState, StateEffect, StateField, Text, type ChangeSpec, type Extension, type TransactionSpec } from "@codemirror/state";
import { automatic, chosen, type Choice, type Range, type Segment, type Versions } from "./chunks";

/** "edited" keeps whatever the result says. */
export type Decision = Choice | "edited";

/** Where each segment is in the result, and what was decided about it. */
export interface Progress {
  segments: readonly Segment[];
  /** First line of each segment, counted from 0, and then the number of lines. */
  starts: readonly number[];
  /** Null for a conflict that is still open, and for anything that isn't a conflict. */
  decisions: readonly (Decision | null)[];
}

const setProgress = StateEffect.define<Progress>();

/** Where a line starts; one past the text for the line after the last. */
const posOf = (doc: Text, line: number) => (line < doc.lines ? doc.line(line + 1).from : doc.length + 1);

export const progressField = StateField.define<Progress>({
  create: () => ({ segments: [], starts: [0], decisions: [] }),
  update(value, tr) {
    // Undoing several edits at once brings one for each; the last is the oldest.
    const set = tr.effects.filter((e) => e.is(setProgress)).pop();
    if (set) return set.value;
    if (!tr.docChanged) return value;
    const { segments, starts, decisions } = value;
    const [old, doc] = [tr.startState.doc, tr.state.doc];
    const moved = starts.map((line) => {
      if (line >= old.lines) return doc.lines;
      const at = tr.changes.mapPos(posOf(old, line), -1);
      const now = doc.lineAt(at);
      // If its line was joined to the one before, a segment starts on the next line.
      return now.from === at ? now.number - 1 : now.number;
    });
    const touched = (i: number) => {
      const [from, to] = [posOf(old, starts[i]), posOf(old, starts[i + 1])];
      let hit = false;
      tr.changes.iterChangedRanges((a, b) => (hit ||= a < to && (a === b ? a >= from : b > from)));
      return hit;
    };
    return { segments, starts: moved, decisions: decisions.map((d, i) => (d && d !== "edited" && touched(i) ? "edited" : d)) };
  },
});

/** Makes undo bring back decisions along with the text. */
export const progress = (initial: Progress): Extension => [
  progressField.init(() => initial),
  invertedEffects.of((tr) => {
    const before = tr.startState.field(progressField);
    return before === tr.state.field(progressField) ? [] : [setProgress.of(before)];
  }),
];

/** The result with every change that doesn't conflict already made. */
export function begin(v: Versions, segments: readonly Segment[]): { doc: Text; progress: Progress } {
  const lines: string[] = [];
  const starts = [0];
  for (const s of segments) starts.push(lines.push(...automatic(v, s)));
  const doc = Text.of(lines.length ? lines : [""]);
  starts[starts.length - 1] = doc.lines;
  return { doc, progress: { segments, starts, decisions: segments.map(() => null) } };
}

/** Replace whole lines, also at the end, where no line break follows. */
function replaceLines(doc: Text, [from, to]: Range, lines: string[]): ChangeSpec {
  if (to < doc.lines) return { from: posOf(doc, from), to: posOf(doc, to), insert: lines.map((l) => l + "\n").join("") };
  if (from > 0) return { from: posOf(doc, from) - 1, to: doc.length, insert: lines.map((l) => "\n" + l).join("") };
  return { from: 0, to: doc.length, insert: lines.join("\n") };
}

/** Settle conflict `i`. Choosing a side replaces what the result says there. */
export function decide(state: EditorState, v: Versions, i: number, decision: Decision): TransactionSpec {
  const now = state.field(progressField);
  const decisions = now.decisions.map((d, n) => (n === i ? decision : d));
  if (decision === "edited") return { effects: setProgress.of({ ...now, decisions }) };
  const lines = chosen(v, now.segments[i], decision);
  const [from, to] = [now.starts[i], now.starts[i + 1]];
  const starts = now.starts.map((s, n) => (n > i ? s + lines.length - (to - from) : s));
  const changes = state.changes(replaceLines(state.doc, [from, to], lines));
  starts[starts.length - 1] = changes.newLength === 0 ? 1 : Math.max(1, starts[starts.length - 1]);
  return { changes, effects: setProgress.of({ ...now, starts, decisions }), userEvent: "input.merge" };
}

/** Conflicts still to be decided, as segment numbers. */
export const openConflicts = ({ segments, decisions }: Progress): number[] =>
  segments.flatMap((s, i) => (s.kind === "conflict" && decisions[i] === null ? [i] : []));

/** The result as it should be in the file. */
export const resultText = (state: EditorState, v: Versions): string => state.doc.toString().replace(/\n/g, v.eol);

export const toDraft = (state: EditorState): string =>
  JSON.stringify({ version: 1, result: state.doc.toString(), ...state.field(progressField) });

const DECISIONS: unknown[] = [null, "yours", "theirs", "both", "edited"];
const KINDS: unknown[] = ["same", "yours", "theirs", "both", "conflict"];

/** Null if the draft is damaged or doesn't fit these versions. */
export function fromDraft(draft: string, v: Versions): ReturnType<typeof begin> | null {
  try {
    const { version, result, segments, starts, decisions } = JSON.parse(draft);
    const doc = Text.of((result as string).split("\n"));
    const covers = (side: "base" | "yours" | "theirs") => {
      let at = 0;
      for (const { [side]: [from, to] } of segments as Segment[]) {
        if (from !== at || !(to >= from)) return false;
        at = to;
      }
      return at === v[side].length;
    };
    const fits =
      version === 1 &&
      covers("base") && covers("yours") && covers("theirs") &&
      segments.every((s: Segment) => KINDS.includes(s.kind)) &&
      starts.length === segments.length + 1 &&
      starts[0] === 0 &&
      starts[segments.length] === doc.lines &&
      starts.every((s: unknown, i: number) => Number.isInteger(s) && (i === 0 || (s as number) >= starts[i - 1])) &&
      decisions.length === segments.length &&
      decisions.every((d: unknown) => DECISIONS.includes(d));
    return fits ? { doc, progress: { segments, starts, decisions } } : null;
  } catch {
    return null;
  }
}
