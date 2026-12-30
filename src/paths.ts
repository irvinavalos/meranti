// Paths inside the project: relative, with forward slashes.

/** Where `path` is after `from` became `to`; null if that didn't move it. */
export function movedPath(path: string, from: string, to: string): string | null {
  if (path === from) return to;
  return path.startsWith(from + "/") ? to + path.slice(from.length) : null;
}

/** Whether `path` is `parent` or in it. */
export const isWithin = (path: string, parent: string) => movedPath(path, parent, parent) !== null;

export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** Without `.` and `..`; null if it leads out of the project. */
export function cleanPath(path: string): string | null {
  const parts: string[] = [];
  for (const p of path.split("/")) {
    if (p === "..") {
      if (parts.pop() === undefined) return null;
    } else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

/** The way from a folder to a file, as LaTeX wants it. */
export function pathFrom(folder: string, path: string): string {
  const from = folder ? folder.split("/") : [];
  const to = path.split("/");
  while (from.length > 0 && to.length > 1 && from[0] === to[0]) (from.shift(), to.shift());
  return [...from.map(() => ".."), ...to].join("/");
}

/** A name for a copy: the next number if there is one, as in homework1.tex, or else a 2 at the end. */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const dot = name.lastIndexOf(".");
  const [stem, ending] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  // The first number, as in sheet3-actions. A year isn't counted up.
  const counted = /^(\D*)(\d{1,3})(?!\d)(.*)$/.exec(stem);
  for (let n = counted ? Number(counted[2]) + 1 : 2; ; n++) {
    const next = counted ? counted[1] + String(n).padStart(counted[2].length, "0") + counted[3] + ending : `${stem}-${n}${ending}`;
    if (!taken.has(next)) return next;
  }
}
