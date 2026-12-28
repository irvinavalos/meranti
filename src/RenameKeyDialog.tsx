import { useEffect, useState, type FormEvent } from "react";
import type { FileChange } from "./api";
import { Dialog } from "./Dialog";
import type { Key } from "./editor/keyAt";

interface Props {
  of: Key;
  /** What renaming it would change; with its own name, where it is used. Rejects if the name can't be used. */
  find: (to: string) => Promise<FileChange[]>;
  onRename: (changes: FileChange[], to: string) => void;
  onClose: () => void;
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const extent = (changes: FileChange[]) =>
  `${count(changes.reduce((n, c) => n + c.edits.length, 0), "place")} in ${count(changes.length, "file")}`;

export function RenameKeyDialog({ of, find, onRename, onClose }: Props) {
  const [name, setName] = useState(of.name);
  const [used, setUsed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void find(of.name).then((c) => setUsed(extent(c)), (e) => setError(String(e))), []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const to = name.trim();
    if (to === of.name) return onClose();
    try {
      onRename(await find(to), to);
      onClose();
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Dialog title={of.kind === "label" ? "Rename label" : "Rename citation key"} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <input data-focus aria-label="New name" value={name} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => (setName(e.target.value), setError(null))} />
        <p className={"note" + (error ? " error" : "")} role="status">{error ?? (used && `Used in ${used}. Files that aren't open are changed on disk; you can undo it afterwards.`)}</p>
        <div className="actions end">
          <button type="button" className="outlined" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!name.trim()}>Rename</button>
        </div>
      </form>
    </Dialog>
  );
}
