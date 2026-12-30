import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import { SHORTCUTS, VIM_KEYS, clashes, comboOf, findShortcuts, keysOf, refusal, type Changes, type ShortcutId } from "./shortcuts";

interface Props {
  changes: Changes;
  vim: boolean;
  onChange: (next: Changes) => void;
  onClose: () => void;
}

/** Waiting for new keys: in place of `old`, or as one more. */
interface Recording {
  id: ShortcutId;
  old: string | null;
  /** Keys that were pressed but belong to others. */
  taken?: { combo: string; by: ShortcutId[] };
  refused?: string;
}

const shown = (key: string) => (key === "ContextMenu" ? "Menu key" : key);

export function ShortcutsDialog({ changes, vim, onChange, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState<Recording | null>(null);
  const found = findShortcuts(query);

  /** Null keys give back the usual ones. */
  const put = (list: [ShortcutId, readonly string[] | null][]) => {
    const next = { ...changes };
    for (const [id, keys] of list) {
      if (keys) next[id] = keys;
      else delete next[id];
    }
    onChange(next);
  };
  const withKey = ({ id, old }: Recording, combo: string): [ShortcutId, string[]] => {
    const now = keysOf(id);
    const keys = old === null ? [...now, combo] : now.map((k) => (k === old ? combo : k));
    return [id, [...new Set(keys)]];
  };
  const remove = (id: ShortcutId, key: string) => put([[id, keysOf(id).filter((k) => k !== key)]]);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      // Those that only move to the buttons of the question.
      if (recording.taken && /^(Tab|Enter| )$/.test(e.key) && !e.ctrlKey && !e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      const combo = comboOf(e);
      if (!combo) return;
      if (combo === "Escape") return setRecording(null);
      const { id, old } = recording;
      if (old !== null && (combo === "Backspace" || (combo === "Delete" && old !== "Delete"))) {
        remove(id, old);
        return setRecording(null);
      }
      const refused = refusal(id, combo);
      if (refused) return setRecording({ id, old, refused });
      const by = clashes(id, combo);
      if (by.length > 0) return setRecording({ id, old, taken: { combo, by } });
      put([withKey(recording, combo)]);
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const take = (r: Recording) => {
    const { combo, by } = r.taken!;
    put([...by.map((id): [ShortcutId, string[]] => [id, keysOf(id).filter((k) => k !== combo)]), withKey(r, combo)]);
    setRecording(null);
  };

  const row = (id: ShortcutId) => {
    const now = recording?.id === id ? recording : null;
    const { what } = SHORTCUTS[id];
    const waiting = <kbd className="waiting" role="status">Press keys</kbd>;
    return (
      <li key={id}>
        <div className="shortcut">
          <span className="grow">{what}</span>
          {changes[id] && (
            <button className="tool" aria-label={`Usual keys for: ${what}`} title={`Back to ${SHORTCUTS[id].keys.map(shown).join(" or ") || "no keys"}`} onClick={() => (setRecording(null), put([[id, null]]))}>
              <Icon name="undo" size={13} />
            </button>
          )}
          <button className="tool add" aria-label={`Add keys for: ${what}`} title="Add keys" onClick={() => setRecording({ id, old: null })}>
            <Icon name="plus" size={13} />
          </button>
          {keysOf(id).map((k) =>
            now?.old === k ? <span key={k}>{waiting}</span> : (
              <button key={k} className="key" aria-label={`Change ${shown(k)}`} title="Change" onClick={() => setRecording({ id, old: k })}>
                <kbd>{shown(k)}</kbd>
              </button>
            ),
          )}
          {now?.old === null && waiting}
        </div>
        {now && (
          <div className="recording">
            {now.taken ? (
              <>
                <p className="note warning" role="alert">
                  {now.taken.combo} is already used for: {now.taken.by.map((other) => SHORTCUTS[other].what).join("; ")}.
                </p>
                <button className="outlined" autoFocus onClick={() => take(now)}>Use it here instead</button>
                <button className="outlined" onClick={() => setRecording(null)}>Cancel</button>
              </>
            ) : (
              <p className={now.refused ? "note warning" : "note"} role={now.refused ? "alert" : undefined}>
                {now.refused ?? `Escape cancels${now.old === null ? "" : ", Backspace removes these keys"}.`}
              </p>
            )}
          </div>
        )}
        {vim && keysOf(id).filter((k) => VIM_KEYS.test(k)).map((k) => (
          <p key={k} className="note">While writing in Vim mode, {k} does what it does in Vim.</p>
        ))}
      </li>
    );
  };

  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <input
        data-focus
        aria-label="Search shortcuts"
        placeholder="Search by name or key"
        value={query}
        onFocus={() => setRecording(null)}
        onChange={(e) => setQuery(e.target.value)}
      />
      {found.map(([group, items]) => (
        <section key={group}>
          <h2>{group}</h2>
          <ul>{items.map(row)}</ul>
        </section>
      ))}
      {found.length === 0 && <p className="note">No shortcut matches.</p>}
      <div className="actions shortcut-foot">
        <span className="note grow">Click keys to change them, or + to add some.</span>
        {Object.keys(changes).length > 0 && (
          <button className="outlined" onClick={() => (setRecording(null), onChange({}))}>Usual keys for everything</button>
        )}
      </div>
    </Dialog>
  );
}
