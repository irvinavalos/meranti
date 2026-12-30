// Every shortcut in one place: handlers, tooltips and the list on F1 all read this, and the user can change the keys.
import { base } from "w3c-keyname";

/** Where a shortcut works: everywhere if nothing is said, in the text, in the file list, in the commit message, or among changes. */
type Where = "text" | "list" | "message" | "changes";

interface Shortcut {
  /** Any of these, like "Ctrl+Shift+Z", unless the user chose others. */
  keys: readonly string[];
  what: string;
  group: string;
  where?: Where;
}

export const SHORTCUTS = {
  compile: { keys: ["Ctrl+S", "Ctrl+Enter"], what: "Save and compile", group: "Project" },
  runScript: { keys: ["F5"], what: "Run the open script, or the last one again", group: "Project" },
  savePdf: { keys: ["Ctrl+Shift+S"], what: "Save the PDF as a file", group: "Project" },
  openPdf: { keys: ["Ctrl+Alt+P"], what: "Open the PDF in your own viewer, for example to print it", group: "Project" },
  goToFile: { keys: ["Ctrl+P"], what: "Go to a file", group: "Project" },
  commands: { keys: ["Ctrl+Shift+P"], what: "Find any command", group: "Project" },
  search: { keys: ["Ctrl+Shift+F"], what: "Search in all files", group: "Project" },
  replaceAll: { keys: ["Ctrl+Shift+H"], what: "Replace in all files", group: "Project" },
  nextTab: { keys: ["Ctrl+Tab", "Ctrl+PageDown"], what: "Next tab", group: "Project" },
  previousTab: { keys: ["Ctrl+Shift+Tab", "Ctrl+PageUp"], what: "Previous tab", group: "Project" },
  toggleSide: { keys: ["Ctrl+B"], what: "Show or hide the side panel", group: "Project" },
  newProject: { keys: ["Ctrl+Shift+N"], what: "New project from a template", group: "Project" },
  open: { keys: ["Ctrl+O"], what: "Open a folder", group: "Project" },
  openFile: { keys: ["Ctrl+Alt+O"], what: "Open a file, with the folder it is in", group: "Project" },
  reopenTab: { keys: ["Ctrl+Shift+T"], what: "Open the last closed tab again", group: "Project" },
  closeTab: { keys: ["Ctrl+W"], what: "Close the tab", group: "Project" },
  settings: { keys: ["Ctrl+,"], what: "Settings", group: "Project" },
  shortcuts: { keys: ["F1"], what: "Keyboard shortcuts", group: "Project" },

  rename: { keys: ["F2"], what: "Rename the selected file or folder", group: "File list", where: "list" },
  trash: { keys: ["Delete"], what: "Move it to the trash", group: "File list", where: "list" },
  fileMenu: { keys: ["Shift+F10", "ContextMenu"], what: "More actions", group: "File list", where: "list" },

  findCursor: { keys: ["Ctrl+J"], what: "Show the cursor's line in the PDF", group: "Editor" },
  findInPdf: { keys: ["Ctrl+Alt+F"], what: "Search in the PDF", group: "Editor" },
  definition: { keys: ["F12"], what: "Go to the label, reference or file at the cursor (or Ctrl+click)", group: "Editor", where: "text" },
  renameKey: { keys: ["F2"], what: "Rename the label or citation key at the cursor everywhere", group: "Editor", where: "text" },
  back: { keys: ["Alt+Left"], what: "Go back to where the cursor was", group: "Editor" },
  forward: { keys: ["Alt+Right"], what: "Go forward again", group: "Editor" },
  goToHeading: { keys: ["Ctrl+Shift+O"], what: "Go to a heading", group: "Editor" },
  nextProblem: { keys: ["F8"], what: "Next problem", group: "Editor", where: "text" },
  previousProblem: { keys: ["Shift+F8"], what: "Previous problem", group: "Editor", where: "text" },
  spelling: { keys: ["Ctrl+."], what: "Correct the spelling of the word at the cursor", group: "Editor" },
  format: { keys: ["Shift+Alt+F"], what: "Format the file, without changing the PDF", group: "Editor" },
  // From here on, run by CodeMirror: see editor/keys.ts.
  suggest: { keys: ["Ctrl+Space"], what: "Suggest commands, citations and labels", group: "Editor", where: "text" },
  find: { keys: ["Ctrl+F"], what: "Find and replace", group: "Editor", where: "text" },
  goToLine: { keys: ["Ctrl+Alt+G"], what: "Go to line", group: "Editor", where: "text" },
  comment: { keys: ["Ctrl+/"], what: "Comment or uncomment", group: "Editor", where: "text" },
  bold: { keys: ["Ctrl+Shift+B"], what: "Bold, or not", group: "Editor", where: "text" },
  emphasise: { keys: ["Ctrl+Shift+I"], what: "Emphasised, or not", group: "Editor", where: "text" },
  wrapCommand: { keys: ["Ctrl+Shift+M"], what: "Put a command around the selection", group: "Editor", where: "text" },
  wrapEnvironment: { keys: ["Ctrl+Shift+E"], what: "Put an environment around the lines", group: "Editor", where: "text" },
  selectNext: { keys: ["Ctrl+D"], what: "Also select the next match", group: "Editor", where: "text" },
  addCursorUp: { keys: ["Ctrl+Alt+Up"], what: "Add a cursor above (Alt+click adds one anywhere)", group: "Editor", where: "text" },
  addCursorDown: { keys: ["Ctrl+Alt+Down"], what: "Add a cursor below", group: "Editor", where: "text" },
  fold: { keys: ["Ctrl+Shift+["], what: "Fold the section or environment", group: "Editor", where: "text" },
  unfold: { keys: ["Ctrl+Shift+]"], what: "Unfold it", group: "Editor", where: "text" },
  foldAll: { keys: ["Ctrl+Alt+["], what: "Fold everything", group: "Editor", where: "text" },
  unfoldAll: { keys: ["Ctrl+Alt+]"], what: "Unfold everything", group: "Editor", where: "text" },
  biggerText: { keys: ["Ctrl+=", "Ctrl+Shift+="], what: "Bigger text, or PDF if you clicked it", group: "Editor" },
  smallerText: { keys: ["Ctrl+-"], what: "Smaller text or PDF", group: "Editor" },
  usualText: { keys: ["Ctrl+0"], what: "Text of the usual size, or a PDF that fits", group: "Editor" },
  moveUp: { keys: ["Alt+Up"], what: "Move the line up", group: "Editor", where: "text" },
  moveDown: { keys: ["Alt+Down"], what: "Move the line down", group: "Editor", where: "text" },
  undo: { keys: ["Ctrl+Z"], what: "Undo", group: "Editor", where: "text" },
  redo: { keys: ["Ctrl+Y", "Ctrl+Shift+Z"], what: "Redo", group: "Editor", where: "text" },

  commitBox: { keys: ["Ctrl+K"], what: "Write a commit message", group: "Git" },
  commit: { keys: ["Ctrl+Enter"], what: "Commit, from the message", group: "Git", where: "message" },
  nextChange: { keys: ["F7"], what: "Next change or conflict", group: "Git", where: "changes" },
  previousChange: { keys: ["Shift+F7"], what: "Previous change or conflict", group: "Git", where: "changes" },
  choice1: { keys: ["Alt+1"], what: "In a conflict: use yours", group: "Git", where: "changes" },
  choice2: { keys: ["Alt+2"], what: "In a conflict: use theirs", group: "Git", where: "changes" },
  choice3: { keys: ["Alt+3"], what: "In a conflict: use both", group: "Git", where: "changes" },
  choice4: { keys: ["Alt+4"], what: "In a conflict: keep it as it is", group: "Git", where: "changes" },
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;
export const ALL = Object.keys(SHORTCUTS) as ShortcutId[];

const defaults = (id: ShortcutId): readonly string[] => SHORTCUTS[id].keys;

/** Keys the user chose; none at all for a shortcut that was switched off. */
export type Changes = { [K in ShortcutId]?: readonly string[] };
let changed: Changes = {};

export const keysOf = (id: ShortcutId): readonly string[] => changed[id] ?? defaults(id);

/** The one to show; empty if there is none. */
export const keyOf = (id: ShortcutId): string => keysOf(id)[0] ?? "";

export const isChanged = (id: ShortcutId) => changed[id] !== undefined;

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

/** Leaves out what isn't a shortcut any more, isn't a key, or is the default anyway. */
export function readChanges(stored: Record<string, unknown>): Changes {
  const read: Changes = {};
  for (const id of ALL) {
    const keys = stored[id];
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string" && /^(Ctrl\+)?(Shift\+)?(Alt\+)?(.|[A-Za-z][A-Za-z0-9]+)$/u.test(k))) continue;
    if (!same(keys, defaults(id))) read[id] = keys;
  }
  return read;
}

/** Applies from the next key press on. */
export function setShortcuts(next: Changes) {
  changed = next;
}

type Pressed = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"> & { keyCode?: number };

/** What the browser calls them. Some systems call Shift+Tab by its own name. */
const KEY_NAMES: Record<string, string> = {
  ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down", ISO_Left_Tab: "Tab", " ": "Space", "+": "=",
};

/** With Shift, a key such as [ writes something else; this is what it writes without. */
function nameOf(e: Pressed): string {
  const name = KEY_NAMES[e.key] ?? e.key;
  if (name.length > 1) return name;
  const plain = e.shiftKey && !/\p{L}/u.test(name) && e.keyCode ? (base as Record<number, string>)[e.keyCode] : undefined;
  return (plain ?? name).toUpperCase();
}

/** The keys that are pressed, the way they are written here; null while there are only Ctrl, Shift and the like. */
export function comboOf(e: Pressed): string | null {
  if (/^(Control|Shift|Alt|AltGraph|Meta|Super|Hyper|CapsLock|NumLock|Dead|Process|Unidentified|Fn|Compose)$/.test(e.key)) return null;
  return [e.ctrlKey || e.metaKey ? "Ctrl+" : "", e.shiftKey ? "Shift+" : "", e.altKey ? "Alt+" : "", nameOf(e)].join("");
}

/** Ctrl first, then Shift and Alt; capital letters. */
const inOrder = (combo: string) => {
  const parts = combo.split("+");
  const key = parts.pop()!;
  return [...["Ctrl", "Shift", "Alt"].filter((m) => parts.includes(m)), key.length === 1 ? key.toUpperCase() : key].join("+");
};

export function matches(e: Pressed, id: ShortcutId): boolean {
  const pressed = comboOf(e);
  return pressed !== null && keysOf(id).some((combo) => inOrder(combo) === pressed);
}

/** A tooltip that ends with the shortcut. */
export const tip = (text: string, id: ShortcutId) => (keyOf(id) ? `${text} (${keyOf(id)})` : text);

/** Whether two shortcuts can be meant by the same key press. */
function meet(a: ShortcutId, b: ShortcutId): boolean {
  const [x, y] = [(SHORTCUTS[a] as Shortcut).where, (SHORTCUTS[b] as Shortcut).where];
  // The commit message comes before the rest, so that Ctrl+Enter there commits.
  if (x === "message" || y === "message") return x === y;
  return !x || !y || x === y;
}

/** Other shortcuts that already have these keys. */
export const clashes = (id: ShortcutId, combo: string): ShortcutId[] =>
  ALL.filter((other) => other !== id && meet(id, other) && keysOf(other).some((k) => inOrder(k) === inOrder(combo)));

/** Keys that writing needs, whatever else they could do. */
const WRITING = /^Ctrl\+[ACVX]$|^(Shift\+)?(Enter|Backspace|Tab|Escape|Space|Left|Right|Up|Down|Home|End|PageUp|PageDown|Delete|Insert)$/;

/** Why these keys can't be used; null if they can. */
export function refusal(id: ShortcutId, combo: string): string | null {
  const where = (SHORTCUTS[id] as Shortcut).where;
  if (where === "list" && !/^(Enter|Space|Up|Down|Left|Right|Tab|Escape)$/.test(combo)) return null;
  if (WRITING.test(combo)) return `${combo} is needed for writing.`;
  if (/^(Shift\+)?.$/u.test(combo)) return "Use Ctrl or Alt with it, or a key such as F5. Otherwise you couldn't type it.";
  return null;
}

/** Ctrl with these is Vim's in the text: scrolling, jumping, visual blocks, numbers, and so on. */
export const VIM_KEYS = /^Ctrl\+[ABCDEFIORUVWXY[]$/;

/** Groups with the shortcuts that contain every word of `query`, in their name or keys. */
export function findShortcuts(query: string): [group: string, items: ShortcutId[]][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, ShortcutId[]>();
  for (const id of ALL) {
    const { group, what } = SHORTCUTS[id];
    const text = `${group} ${what} ${keysOf(id).join(" ")}`.toLowerCase();
    if (words.every((w) => text.includes(w))) groups.set(group, [...(groups.get(group) ?? []), id]);
  }
  return [...groups];
}
