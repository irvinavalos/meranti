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
