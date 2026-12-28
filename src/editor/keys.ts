// Runs CodeMirror's commands by the keys in shortcuts.ts, which the user can change.
import { startCompletion } from "@codemirror/autocomplete";
import { addCursorAbove, addCursorBelow, moveLineDown, moveLineUp, redo, toggleComment, undo } from "@codemirror/commands";
import { foldAll, foldCode, unfoldAll, unfoldCode } from "@codemirror/language";
import { nextDiagnostic, previousDiagnostic } from "@codemirror/lint";
import { gotoLine, openSearchPanel, selectNextOccurrence } from "@codemirror/search";
import { EditorView, type Command, type KeyBinding } from "@codemirror/view";
import { matches, type ShortcutId } from "../shortcuts";
import { wrapIn, wrapInCommand, wrapInEnvironment } from "./snippets";

export const EDITOR_COMMANDS = {
  nextProblem: nextDiagnostic,
  previousProblem: previousDiagnostic,
  suggest: startCompletion,
  find: openSearchPanel,
  goToLine: gotoLine,
  comment: toggleComment,
  bold: wrapIn("textbf"),
  emphasise: wrapIn("emph"),
  wrapCommand: wrapInCommand,
  wrapEnvironment: wrapInEnvironment,
  selectNext: selectNextOccurrence,
  addCursorUp: addCursorAbove,
  addCursorDown: addCursorBelow,
  fold: foldCode,
  unfold: unfoldCode,
  foldAll,
  unfoldAll,
  moveUp: moveLineUp,
  moveDown: moveLineDown,
  undo,
  redo,
} satisfies { [K in ShortcutId]?: Command };

const entries = Object.entries(EDITOR_COMMANDS) as [ShortcutId, Command][];

/** Belongs before every keymap, and after Vim. */
export const editorKeys = EditorView.domEventHandlers({
  keydown(e, view) {
    if (e.isComposing) return false;
    const found = entries.find(([id]) => matches(e, id));
    return !!found && found[1](view);
  },
});

/** What is left of CodeMirror's own keys: those of commands that aren't in the list. */
export function others(...keymaps: (readonly KeyBinding[])[]): KeyBinding[] {
  const ours = new Set<unknown>(entries.map(([, run]) => run));
  return [
    ...keymaps.flat().filter((b) => !ours.has(b.run)),
    // From inside the panel, it goes back to the field.
    { key: "Mod-f", run: openSearchPanel, scope: "search-panel" },
  ];
}
