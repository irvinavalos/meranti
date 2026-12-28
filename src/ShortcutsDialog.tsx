import { useState } from "react";
import { Dialog } from "./Dialog";
import { findShortcuts } from "./shortcuts";

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const found = findShortcuts(query);
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <input
        data-focus
        aria-label="Search shortcuts"
        placeholder="Search by name or key"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {found.map(([group, items]) => (
        <section key={group}>
          <h2>{group}</h2>
          <ul>
            {items.map((s) => (
              <li key={s.what} className="shortcut">
                <span className="grow">{s.what}</span>
                {s.keys.map((k) => (
                  <kbd key={k}>{k === "ContextMenu" ? "Menu key" : k}</kbd>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {found.length === 0 && <p className="note">No shortcut matches.</p>}
    </Dialog>
  );
}
