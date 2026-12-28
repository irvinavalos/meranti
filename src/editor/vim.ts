import { Compartment, type Extension, type StateEffect } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { Vim, getCM, vim } from "@replit/codemirror-vim";
import { VIM_KEYS, comboOf } from "../shortcuts";
import { vimStatus } from "./place";

const mark = new Compartment();
let on = false;

/** What Vim's commands for files do; set by the app. */
export const vimActions = {
  /** Resolves to false if the file couldn't be saved. */
  save: async (): Promise<boolean> => false,
  /** Asks about unsaved changes, also for `:q!`. */
  close: () => {},
  open: () => {},
};

Vim.defineEx("write", "w", () => void vimActions.save());
Vim.defineEx("quit", "q", () => vimActions.close());
const saveAndClose = () => void vimActions.save().then((saved) => saved && vimActions.close());
Vim.defineEx("wq", "wq", saveAndClose);
Vim.defineEx("xit", "x", saveAndClose);
Vim.defineEx("edit", "e", () => vimActions.open());

/** Tells the status bar. Comes after Vim's own plugin, which makes what it listens to. */
const report = ViewPlugin.define((view) => {
  const cm = getCM(view);
  const tell = () => {
    const now = cm?.state.vim;
    vimStatus.set({ mode: now?.mode || "normal", keys: (!cm?.state.dialog && now?.status) || "" });
  };
  // Vim notes a key only after telling of it.
  const soon = () => queueMicrotask(tell);
  const events = ["vim-mode-change", "vim-command-done", "vim-keypress"];
  for (const e of events) cm?.on(e, soon);
  tell();
  return { destroy: () => events.forEach((e) => cm?.off(e, soon)) };
});

/** Outside of insert mode Tab would still indent, or expand a snippet. */
const quietTab = EditorView.domEventHandlers({
  keydown(e, view) {
    if (e.key !== "Tab" || e.ctrlKey || e.altKey || getCM(view)?.state.vim?.insertMode) return false;
    e.preventDefault();
    return true;
  },
});

const extension = (): Extension => (on ? [vim(), quietTab, report] : []);

/** Belongs before every other key binding. */
export const vimKeys = (): Extension => mark.of(extension());

/** Applies to editors made later; dispatch the effect to those that exist. */
export function setVim(next: boolean): StateEffect<unknown> {
  on = next;
  if (!on) vimStatus.set(null);
  return mark.reconfigure(extension());
}

/** Keys that Vim needs more than the app does, whatever the user has put on them. */
export const vimWants = (e: KeyboardEvent): boolean =>
  on && VIM_KEYS.test(comboOf(e) ?? "") && !!(e.target as Element).closest?.(".editor .cm-editor");
