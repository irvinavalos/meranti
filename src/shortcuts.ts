// Every shortcut in one place: handlers, tooltips and the list on F1 all read this.

interface Shortcut {
  /** Any of these, like "Ctrl+Shift+Z". */
  keys: readonly string[];
  what: string;
  group: string;
}

export const SHORTCUTS = {
  compile: { keys: ["Ctrl+S", "Ctrl+Enter"], what: "Save and compile", group: "Project" },
  open: { keys: ["Ctrl+O"], what: "Open a folder", group: "Project" },
  closeTab: { keys: ["Ctrl+W"], what: "Close the tab", group: "Project" },
  settings: { keys: ["Ctrl+,"], what: "Settings", group: "Project" },
  shortcuts: { keys: ["F1"], what: "Keyboard shortcuts", group: "Project" },

  rename: { keys: ["F2"], what: "Rename the selected file or folder", group: "File list" },
  trash: { keys: ["Delete"], what: "Move it to the trash", group: "File list" },
  fileMenu: { keys: ["Shift+F10", "ContextMenu"], what: "More actions", group: "File list" },

  findCursor: { keys: ["Ctrl+J"], what: "Show the cursor's line in the PDF", group: "Editor" },
  nextProblem: { keys: ["F8"], what: "Next problem", group: "Editor" },
  previousProblem: { keys: ["Shift+F8"], what: "Previous problem", group: "Editor" },
  // From here to the next group, CodeMirror's own keys.
  suggest: { keys: ["Ctrl+Space"], what: "Suggest commands, citations and labels", group: "Editor" },
  find: { keys: ["Ctrl+F"], what: "Find and replace", group: "Editor" },
  goToLine: { keys: ["Ctrl+Alt+G"], what: "Go to line", group: "Editor" },
  comment: { keys: ["Ctrl+/"], what: "Comment or uncomment", group: "Editor" },
  selectNext: { keys: ["Ctrl+D"], what: "Also select the next match", group: "Editor" },
  addCursorUp: { keys: ["Ctrl+Alt+Up"], what: "Add a cursor above (Alt+click adds one anywhere)", group: "Editor" },
  addCursorDown: { keys: ["Ctrl+Alt+Down"], what: "Add a cursor below", group: "Editor" },
  fold: { keys: ["Ctrl+Shift+["], what: "Fold the section or environment", group: "Editor" },
  unfold: { keys: ["Ctrl+Shift+]"], what: "Unfold it", group: "Editor" },
  foldAll: { keys: ["Ctrl+Alt+["], what: "Fold everything", group: "Editor" },
  unfoldAll: { keys: ["Ctrl+Alt+]"], what: "Unfold everything", group: "Editor" },
  moveUp: { keys: ["Alt+Up"], what: "Move the line up", group: "Editor" },
  moveDown: { keys: ["Alt+Down"], what: "Move the line down", group: "Editor" },
  undo: { keys: ["Ctrl+Z"], what: "Undo", group: "Editor" },
  redo: { keys: ["Ctrl+Y", "Ctrl+Shift+Z"], what: "Redo", group: "Editor" },

  commitBox: { keys: ["Ctrl+K"], what: "Write a commit message", group: "Git" },
  commit: { keys: ["Ctrl+Enter"], what: "Commit, from the message", group: "Git" },
  nextChange: { keys: ["F7"], what: "Next change or conflict", group: "Git" },
  previousChange: { keys: ["Shift+F7"], what: "Previous change or conflict", group: "Git" },
  choice1: { keys: ["Alt+1"], what: "In a conflict: use yours", group: "Git" },
  choice2: { keys: ["Alt+2"], what: "In a conflict: use theirs", group: "Git" },
  choice3: { keys: ["Alt+3"], what: "In a conflict: use both", group: "Git" },
  choice4: { keys: ["Alt+4"], what: "In a conflict: keep it as it is", group: "Git" },
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

type Pressed = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

export function matches(e: Pressed, id: ShortcutId): boolean {
  return SHORTCUTS[id].keys.some((combo) => {
    const parts = combo.split("+");
    const key = parts.pop()!;
    return (
      e.key.toLowerCase() === key.toLowerCase() &&
      (e.ctrlKey || e.metaKey) === parts.includes("Ctrl") &&
      e.shiftKey === parts.includes("Shift") &&
      e.altKey === parts.includes("Alt")
    );
  });
}

/** A tooltip that ends with the shortcut. */
export const tip = (text: string, id: ShortcutId) => `${text} (${SHORTCUTS[id].keys[0]})`;

/** The way CodeMirror writes it. */
export const editorKey = (id: ShortcutId) => SHORTCUTS[id].keys[0].split("+").join("-");

/** Groups with the shortcuts that contain every word of `query`, in their name or keys. */
export function findShortcuts(query: string): [group: string, items: Shortcut[]][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, Shortcut[]>();
  for (const s of Object.values<Shortcut>(SHORTCUTS)) {
    const text = `${s.group} ${s.what} ${s.keys.join(" ")}`.toLowerCase();
    if (words.every((w) => text.includes(w))) groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
  }
  return [...groups];
}
