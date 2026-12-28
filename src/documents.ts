// Which document is compiled when a project has several, such as one for each week.
import type { Document } from "./api";

/**
 * `fixed` is what the project's settings say, `active` the open file, and `last` the document before.
 * `documents` begins with the likeliest.
 */
export function chooseMain(documents: readonly Document[], fixed: string | null, active: string | null, last: string | null): string | null {
  if (fixed) return fixed;
  const there = (path: string | null) => documents.some((d) => d.path === path);
  if (active && there(active)) return active;
  const users = documents.filter((d) => active && d.parts.includes(active)).map((d) => d.path);
  if (users.length > 0) return last && users.includes(last) ? last : users[0];
  return last && there(last) ? last : (documents[0]?.path ?? null);
}

/** Whether the open file is a document that isn't compiled because the settings name another. */
export function passedOver(documents: readonly Document[], fixed: string | null, active: string | null): boolean {
  if (!fixed || !active || active === fixed) return false;
  return documents.some((d) => d.path === active) && !documents.find((d) => d.path === fixed)?.parts.includes(active);
}
