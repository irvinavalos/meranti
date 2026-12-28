// Marks misspelled words. Which words are prose is found here, whether they are right in Rust (spell.rs).
import { type Extension, type Range, StateEffect } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { api, type SpellWords } from "../api";
import { isOrdinary, proseWords, type Word } from "./prose";

/** How long typing must pause before the text is checked again. */
const DELAY = 350;

/** A misspelled word the user asked about, and where on the screen it is. */
export interface Misspelled extends Word {
  x: number;
  y: number;
}

/** Null while spelling isn't checked. */
let language: string | null = null;
let own: ReadonlySet<string> = new Set();
/** Words already looked up in this language. */
let known = new Map<string, boolean>();
let onError: (e: unknown) => void = console.error;
const live = new Set<Checker>();

/** A list has a word as it is written there, or with a capital at the start of a sentence. */
export const inList = (list: ReadonlySet<string>, word: string) => {
  const plain = word.replace(/’/g, "'");
  return list.has(plain) || list.has(plain[0].toLowerCase() + plain.slice(1));
};

/** Applies at once to the editor that is shown. */
export function setSpelling(next: { language: string | null; words: SpellWords; onError: (e: unknown) => void }) {
  if (next.language !== language) known = new Map();
  language = next.language;
  own = new Set([...next.words.personal, ...next.words.project]);
  onError = next.onError;
  for (const checker of live) void checker.check();
}

const redraw = StateEffect.define<null>();
const mark = Decoration.mark({ class: "cm-misspelled" });

class Checker {
  marks: DecorationSet = Decoration.none;
  private timer = 0;
  /** The word being typed isn't finished. */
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
    let wrong: Word[] = [];
    if (language) {
      // With \n, so that places are those of the document.
      const words = proseWords(doc.sliceString(0, undefined, "\n")).filter((w) => isOrdinary(w.text) && !inList(own, w.text));
      const [asked, answers] = [language, known];
      const fresh = [...new Set(words.map((w) => w.text))].filter((w) => !answers.has(w));
      if (fresh.length > 0) {
        try {
          const bad = new Set(await api.spellCheck(asked, fresh));
          for (const w of fresh) answers.set(w, !bad.has(w));
        } catch (e) {
          if (round === this.round) onError(e);
          return;
        }
      }
      // An edit or another language has started a check of its own.
      if (round !== this.round || doc !== this.view.state.doc) return;
      wrong = words.filter((w) => !answers.get(w.text));
      const at = this.view.state.selection.main.head;
      if (this.typing) wrong = wrong.filter((w) => at < w.from || at > w.to);
    }
    if (wrong.length === 0 && this.marks.size === 0) return;
    this.marks = Decoration.set(wrong.map((w): Range<Decoration> => mark.range(w.from, w.to)));
    this.view.dispatch({ effects: redraw.of(null) });
  }

  /** The marked word at a place. */
  at(pos: number): Word | null {
    let found: Word | null = null;
    this.marks.between(pos, pos, (from, to) => {
      found = { from, to, text: this.view.state.sliceDoc(from, to) };
    });
    return found;
  }
}

const plugin = ViewPlugin.fromClass(Checker, { decorations: (c) => c.marks });

/** The misspelled word at a place in the text, if there is one. */
export function misspelledAt(view: EditorView, pos: number): Misspelled | null {
  const word = view.plugin(plugin)?.at(pos);
  const box = word && view.coordsAtPos(word.from);
  return box ? { ...word, x: box.left, y: box.bottom + 4 } : null;
}

/** `onAsk` gets the word that was clicked with the right button. */
export function spelling(onAsk: (word: Misspelled) => void): Extension {
  return [
    plugin,
    EditorView.domEventHandlers({
      contextmenu(e, view) {
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const word = pos === null ? null : misspelledAt(view, pos);
        if (!word) return false;
        e.preventDefault();
        onAsk(word);
        return true;
      },
    }),
  ];
}
