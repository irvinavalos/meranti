import { useState, type FormEvent } from "react";
import { Dialog } from "./Dialog";

interface Props {
  name: string;
  main: string;
  /** Rejects with the reason if it can't be done. */
  onSave: (name: string, whole: boolean) => Promise<void>;
  onClose: () => void;
}

export function SaveTemplateDialog({ name: first, main, onSave, onClose }: Props) {
  const [name, setName] = useState(first);
  const [whole, setWhole] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await onSave(name, whole);
      onClose();
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Dialog title="Save as a template" onClose={onClose}>
      <form className="new-project" onSubmit={(e) => void submit(e)}>
        <label className="setting"><span className="grow">Name</span><input data-focus value={name} onFocus={(e) => e.target.select()} onChange={(e) => (setName(e.target.value), setError(null))} /></label>
        <label className="setting">
          <span className="grow">What to keep<span className="note">{whole ? "Every file of the project, with its text." : `The preamble of ${main} and the files it needs, without any text.`}</span></span>
          <select value={whole ? "whole" : "preamble"} onChange={(e) => setWhole(e.target.value === "whole")}>
            <option value="preamble">Only the preamble</option>
            <option value="whole">The whole project</option>
          </select>
        </label>
        <p className={"note" + (error ? " error" : "")} role="status">{error ?? "Its snippets come along. New projects ask for the title and author again."}</p>
        <div className="actions end">
          <button type="button" className="outlined" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!name.trim()}>Save</button>
        </div>
      </form>
    </Dialog>
  );
}
