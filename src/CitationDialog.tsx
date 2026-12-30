import { useState, type FormEvent } from "react";
import { api } from "./api";
import { doiIn, doiOf, entriesIn, keyFor, keysIn, parseEntry, writeEntry, type Entry } from "./bibtex";
import { Dialog } from "./Dialog";

/** Made if the project has no bibliography. */
const NEW = "references.bib";

interface Props {
  /** Bibliographies of the project. */
  files: string[];
  read: (path: string) => Promise<string>;
  /** Whether there is a place in a .tex file to cite it. */
  canCite: boolean;
  /** `entry` is null if it is in the bibliography already. */
  onAdd: (file: string, key: string, entry: string | null, cite: boolean) => void;
  onClose: () => void;
}

export function CitationDialog({ files, read, canCite, onAdd, onClose }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Entry | null>(null);
  const [there, setThere] = useState<{ file: string; key: string } | null>(null);
  const [key, setKey] = useState("");
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const [file, setFile] = useState(files[0] ?? NEW);

  const lookUp = async (e: FormEvent) => {
    e.preventDefault();
    const pasted = parseEntry(text);
    const doi = pasted ? doiOf(text) : doiIn(text);
    if (!doi && !pasted) return setError("There is no DOI in this. One looks like 10.1093/comjnl/27.2.97; an arXiv number works too.");
    setBusy(true);
    setError(null);
    try {
      const keys = new Set<string>();
      for (const path of files) {
        for (const [small, { key, doi: other }] of keysIn(await read(path))) {
          keys.add(small);
          if (doi && other === doi.toLowerCase()) return setThere({ file: path, key });
        }
      }
      const entry = pasted ?? parseEntry(await api.lookUpDoi(doi!));
      if (!entry) throw "The answer of doi.org can't be read as a BibTeX entry.";
      setTaken(keys);
      const own = pasted && entriesIn(text)?.[0].key;
      setKey(own && !keys.has(own.toLowerCase()) ? own : keyFor(entry, keys));
      setFound(entry);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const problem = !/^[^\s,{}()\\%#~"'=]+$/.test(key) ? "This key can't be used." : taken.has(key.toLowerCase()) ? "This key is taken." : null;
  const add = (cite: boolean) => {
    if (there) onAdd(there.file, there.key, null, cite);
    else onAdd(file, key, writeEntry(found!, key), cite);
    onClose();
  };
  const buttons = (
    <div className="actions end">
      <button type="button" className="outlined" onClick={onClose}>Cancel</button>
      {found && <button type="button" className={canCite ? "outlined" : "primary"} disabled={!!problem} onClick={() => add(false)}>Add</button>}
      {(found || there) && canCite && <button className="primary" disabled={!!found && !!problem}>{there ? "Cite" : "Add and cite"}</button>}
      {!found && !there && <button className="primary" disabled={busy || !text.trim()}>{busy ? "Looking…" : "Look up"}</button>}
    </div>
  );
  return (
    <Dialog title="Add a citation" onClose={onClose}>
      {found || there ? (
        <form className="citation" onSubmit={(e) => (e.preventDefault(), add(true))}>
          {there ? (
            <p>This is in {there.file} already, as {there.key}.</p>
          ) : (
            <>
              <pre>{writeEntry(found!, key)}</pre>
              <label className="setting"><span className="grow">Key</span><input autoFocus spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} /></label>
              <label className="setting">
                <span className="grow">Bibliography{files.length === 0 && <span className="note">A new file</span>}</span>
                {files.length > 1 ? <select value={file} onChange={(e) => setFile(e.target.value)}>{files.map((f) => <option key={f}>{f}</option>)}</select> : file}
              </label>
              {problem && <p className="note error" role="status">{problem}</p>}
            </>
          )}
          {buttons}
        </form>
      ) : (
        <form className="citation" onSubmit={(e) => void lookUp(e)}>
          <input data-focus aria-label="DOI, arXiv number or BibTeX" placeholder="DOI or arXiv number, a link with one, or BibTeX" spellCheck={false} value={text} onChange={(e) => (setText(e.target.value), setError(null))} />
          <p className={"note" + (error ? " error" : "")} role="status">{error ?? "This asks doi.org, so it needs a connection. Nothing but the DOI is sent."}</p>
          {buttons}
        </form>
      )}
    </Dialog>
  );
}
