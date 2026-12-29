// What was open, per project, and which projects. Kept on this computer, not in the project.

export interface OpenTab {
  path: string;
  /** Offset of the cursor. */
  at: number;
}

export interface Session {
  tabs: OpenTab[];
  active: string | null;
  /** The document that was compiled, as the open file may be none. */
  main?: string | null;
}

export interface Recent {
  root: string;
  name: string;
  /** The session it was left with, if any. */
  session: Session;
}

const KEY = "recent";
const MOST = 12;

const isTab = (v: unknown): v is OpenTab => {
  const t = v as OpenTab | null;
  return typeof t === "object" && t !== null && typeof t.path === "string" && Number.isInteger(t.at) && t.at >= 0;
};
const isRecent = (v: unknown): v is Recent => {
  const r = v as Recent | null;
  return (
    typeof r === "object" && r !== null && typeof r.root === "string" && typeof r.name === "string" &&
    Array.isArray(r.session?.tabs) && r.session.tabs.every(isTab) &&
    (r.session.active === null || typeof r.session.active === "string") &&
    (r.session.main == null || typeof r.session.main === "string")
  );
};

/** The last opened first. */
export function recentProjects(): Recent[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(all) ? all.filter(isRecent) : [];
  } catch {
    return [];
  }
}

function store(all: Recent[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all.slice(0, MOST)));
  } catch (e) {
    console.error(e); // Only a convenience.
  }
}

const others = (root: string) => recentProjects().filter((r) => r.root !== root);

/** Note that a project was opened. Returns what was open in it the last time. */
export function openedProject(root: string, name: string): Session {
  const session = recentProjects().find((r) => r.root === root)?.session ?? { tabs: [], active: null };
  store([{ root, name, session }, ...others(root)]);
  return session;
}

export function keepSession(root: string, session: Session) {
  // In place, so that a window left open doesn't move its project up.
  store(recentProjects().map((r) => (r.root === root ? { ...r, session } : r)));
}

export const forgetProject = (root: string) => store(others(root));
