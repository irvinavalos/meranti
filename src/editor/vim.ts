import { Compartment, type Extension, type StateEffect } from "@codemirror/state";
import { Vim, vim } from "@replit/codemirror-vim";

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

const extension = (): Extension => (on ? vim({ status: true }) : []);

/** Belongs before every other key binding. */
export const vimKeys = (): Extension => mark.of(extension());

/** Applies to editors made later; dispatch the effect to those that exist. */
export function setVim(next: boolean): StateEffect<unknown> {
  on = next;
  return mark.reconfigure(extension());
}

/** Keys that Vim needs more than the app does: jumping back, scrolling back, and deleting a word while typing. */
export const vimWants = (e: KeyboardEvent): boolean =>
  on && e.ctrlKey && !e.shiftKey && !e.altKey && ["b", "o", "w"].includes(e.key.toLowerCase()) && !!(e.target as Element).closest?.(".editor .cm-editor");
