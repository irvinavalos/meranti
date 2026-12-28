import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";

interface Props {
  /** The words of the file in the editor, and of what is selected in it; null if there is none. */
  file: { path: string; words: number; selected: number | null } | null;
  /** The words of each file of the document. */
  count: () => Promise<{ path: string; words: number }[]>;
  onClose: () => void;
}

const written = (n: number) => n.toLocaleString("en");

export function CountDialog({ file, count, onClose }: Props) {
  const [parts, setParts] = useState<{ path: string; words: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void count().then(setParts, (e) => setError(String(e))), []);
  return (
    <Dialog title="Word count" onClose={onClose}>
      <table className="counts">
        <tbody>
          {file && file.selected !== null && <tr><th>Selected</th><td>{written(file.selected)}</td></tr>}
          {file && <tr><th>This file <span className="where">{file.path}</span></th><td>{written(file.words)}</td></tr>}
          {parts && <tr className="sum"><th>The document</th><td>{written(parts.reduce((n, p) => n + p.words, 0))}</td></tr>}
          {parts && parts.length > 1 && parts.map((p) => <tr key={p.path} className="part"><th>{p.path}</th><td>{written(p.words)}</td></tr>)}
        </tbody>
      </table>
      <p className={"note" + (error ? " error" : "")}>{error ?? "With headings, captions, footnotes and tables; without maths, the bibliography and what packages add."}</p>
    </Dialog>
  );
}
