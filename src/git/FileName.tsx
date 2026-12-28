import type { Change } from "../api";
import { FileIcon } from "../Icon";

const LETTERS = { added: "A", modified: "M", deleted: "D", renamed: "R", conflict: "!", resolved: "✓" } as const;

export function FileName({ path }: { path: string }) {
  const slash = path.lastIndexOf("/") + 1;
  return (
    <>
      <FileIcon name={path} />
      <span className="grow">
        {path.slice(slash)} <span className="where">{path.slice(0, slash)}</span>
      </span>
    </>
  );
}

export function Letter({ kind }: { kind: Change | "conflict" | "resolved" }) {
  return (
    <span className={"letter " + kind} title={kind} aria-label={kind}>
      {LETTERS[kind]}
    </span>
  );
}
