import type { Change } from "../api";

const LETTERS = { added: "A", modified: "M", deleted: "D", renamed: "R", conflict: "!" } as const;

export function FileName({ path }: { path: string }) {
  const slash = path.lastIndexOf("/") + 1;
  return (
    <span className="grow">
      {path.slice(slash)} <span className="where">{path.slice(0, slash)}</span>
    </span>
  );
}

export function Letter({ kind }: { kind: Change | "conflict" }) {
  return (
    <span className={"letter " + kind} title={kind} aria-label={kind}>
      {LETTERS[kind]}
    </span>
  );
}
