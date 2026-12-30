// What the user can choose about the editor. Kept in one compartment, so that a change reaches open files at once.
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { indentUnit } from "@codemirror/language";
import { Compartment, EditorState, countColumn, type ChangeSpec, type Extension, type Range, type StateEffect, Text } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  drawSelection,
  highlightActiveLine,
  highlightTrailingWhitespace,
  highlightWhitespace,
  keymap,
  lineNumbers,
  scrollPastEnd,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { linkedNames } from "./environment";
import { formulas } from "./formula";
import { minimap } from "./minimap";

/** Everything that can be chosen, the usual first. Changing that needs a line in `keepOldChoices`. */
export const CHOICES = {
  numbers: ["on", "relative", "off"],
  activeLine: [true, false],
  wrap: [true, false],
  /** Column of a vertical line; 0 for none. */
  ruler: [0, 72, 80, 100, 120],
  guides: [false, true],
  spaces: ["none", "trailing", "all"],
  pastEnd: [false, true],
  minimap: [false, true],
  cursor: ["line", "block", "underline"],
  blink: [true, false],
  /** What Tab adds: this many spaces, or a tab. */
  indent: ["2", "4", "8", "tab"],
  tabWidth: [4, 2, 8],
  brackets: [true, false],
  suggest: [true, false],
  /** Typing in the name of a \begin changes its \end too, and the other way round. */
  linkEnds: [true, false],
  /** Marks misspelled words; in which language is chosen elsewhere. */
  spelling: [true, false],
  /** A look at the formula the cursor is in. */
  formula: [false, true],
  /** Marks references to nothing, and labels that aren't used. */
  references: [false, true],
  /** What happens if a snippet needs something that the preamble doesn't have. */
  needs: ["add", "ask"],
  /** Saving without being asked, and without compiling; a pause includes leaving. */
  autosave: ["off", "pause", "leave"],
  /** These happen when the user saves, not when Meranti does it by itself. */
  trim: [false, true],
  finalNewline: [false, true],
  format: [false, true],
} as const;

export type EditorOptions = { -readonly [K in keyof typeof CHOICES]: (typeof CHOICES)[K][number] };

/** Fills in what is missing or no longer a choice. */
export function readOptions(stored: Record<string, unknown>): EditorOptions {
  const entries = Object.entries(CHOICES).map(([key, all]) => [key, (all as readonly unknown[]).includes(stored[key]) ? stored[key] : all[0]]);
  return Object.fromEntries(entries) as EditorOptions;
}

/** The current line keeps its own number, as in Vim with both kinds on. */
export function relativeNumber(line: number, state: EditorState): string {
  const current = state.doc.lineAt(state.selection.main.head).number;
  return String(line === current ? line : Math.abs(line - current));
}

const DEEPEST = 10;

/** How many guides belong in a line's indentation. */
export function guidesIn(text: string, step: number, tabWidth: number): number {
  const space = /^[ \t]*/.exec(text)![0];
  if (space.length === text.length) return 0; // A blank line.
  return Math.min(DEEPEST, Math.ceil(countColumn(space, tabWidth) / step));
}

function indentGuides(step: number): Extension {
  const marks = Array.from({ length: DEEPEST + 1 }, (_, n) => Decoration.line({ class: `cm-guides-${n}` }));
  const draw = (view: EditorView): DecorationSet => {
    const found: Range<Decoration>[] = [];
    for (const { from, to } of view.visibleRanges)
      for (let at = from; at <= to; ) {
        const line = view.state.doc.lineAt(at);
        const n = guidesIn(line.text, step, view.state.tabSize);
        if (n) found.push(marks[n].range(line.from));
        at = line.to + 1;
      }
    return Decoration.set(found, true);
  };
  const looks = Object.fromEntries(
    marks.slice(1).map((_, i) => [
      `.cm-guides-${i + 1}`,
      {
        backgroundImage: `repeating-linear-gradient(to right, var(--guide-line) 0 1px, transparent 1px ${step}ch)`,
        backgroundSize: `${(i + 1) * step}ch 100%`,
        backgroundPosition: "4px 0",
        backgroundRepeat: "no-repeat",
      },
    ]),
  );
  return [
    EditorView.theme(looks),
    ViewPlugin.fromClass(
      class {
        shown: DecorationSet;
        constructor(view: EditorView) {
          this.shown = draw(view);
        }
        update(u: ViewUpdate) {
          if (u.docChanged || u.viewportChanged) this.shown = draw(u.view);
        }
      },
      { decorations: (p) => p.shown },
    ),
  ];
}

const CURSORS: Record<EditorOptions["cursor"], Extension> = {
  line: [],
  block: EditorView.theme({ ".cm-cursor": { borderLeft: "none", width: "1ch", backgroundColor: "var(--accent)", opacity: "0.5" } }),
  underline: EditorView.theme({ ".cm-cursor": { borderLeft: "none", width: "1ch", borderBottom: "2px solid var(--accent)" } }),
};

/** A single line behind the text; the text starts 4px in. */
const ruler = (column: number) =>
  EditorView.theme({
    ".cm-content": {
      backgroundImage: "linear-gradient(var(--guide-line), var(--guide-line))",
      backgroundSize: "1px 100%",
      backgroundPosition: `calc(4px + ${column}ch) 0`,
      backgroundRepeat: "no-repeat",
    },
  });

/** Some text stays visible on both sides of the cursor. The gutters cover the left edge. */
const roomBeside = EditorView.scrollMargins.of((view) => ({
  left: (view.dom.querySelector<HTMLElement>(".cm-gutters")?.offsetWidth ?? 0) + 48,
  right: 48,
}));

function extension(o: EditorOptions): Extension {
  return [
    o.numbers === "off" ? [] : lineNumbers(o.numbers === "relative" ? { formatNumber: relativeNumber } : {}),
    // The gutter still marks the line, which is also what makes relative numbers follow the cursor.
    o.activeLine ? highlightActiveLine() : EditorView.theme({ ".cm-activeLineGutter": { backgroundColor: "transparent" } }),
    o.wrap ? EditorView.lineWrapping : roomBeside,
    o.ruler ? ruler(o.ruler) : [],
    o.formula ? formulas : [],
    o.linkEnds ? linkedNames : [],
    o.guides ? indentGuides(o.indent === "tab" ? o.tabWidth : Number(o.indent)) : [],
    o.spaces === "all" ? [highlightWhitespace(), highlightTrailingWhitespace()] : o.spaces === "trailing" ? highlightTrailingWhitespace() : [],
    o.pastEnd ? scrollPastEnd() : [],
    o.minimap ? minimap : [],
    drawSelection({ cursorBlinkRate: o.blink ? 1200 : 0 }),
    CURSORS[o.cursor],
    indentUnit.of(o.indent === "tab" ? "\t" : " ".repeat(Number(o.indent))),
    EditorState.tabSize.of(o.tabWidth),
    o.brackets ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : [],
  ];
}

const mark = new Compartment();
let now = readOptions({});

/** Belongs before the usual key bindings, and where the line numbers go among the gutters. */
export const userOptions = (): Extension => mark.of(extension(now));

/** Whether suggestions come up while typing. */
export const suggests = () => now.suggest;

/** Applies to editors made later; dispatch the effect to those that exist. */
export function setOptions(next: EditorOptions): StateEffect<unknown> {
  now = next;
  return mark.reconfigure(extension(next));
}

const BREAK = Text.of(["", ""]);

/** What to change before saving. */
export function tidy(doc: Text, o: Pick<EditorOptions, "trim" | "finalNewline">): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  if (o.trim)
    for (let n = 1, from = 0; n <= doc.lines; n++) {
      const { text } = doc.line(n);
      const length = text.replace(/[ \t]+$/, "").length;
      if (length < text.length) changes.push({ from: from + length, to: from + text.length });
      from += text.length + 1;
    }
  const last = doc.line(doc.lines).text;
  if (o.finalNewline && (o.trim ? last.trim() : last)) changes.push({ from: doc.length, insert: BREAK });
  return changes;
}
