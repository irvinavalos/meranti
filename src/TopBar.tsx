import { Icon } from "./Icon";
import { SHORTCUTS, tip } from "./shortcuts";

interface Props {
  /** Null while none is open. */
  project: string | null;
  side: boolean;
  onSide: () => void;
  /** Null while there is no room for it. */
  pdf: boolean | null;
  onPdf: () => void;
  onOpen: () => void;
  onFind: () => void;
  onCommands: () => void;
  onShortcuts: () => void;
  onSettings: () => void;
}

/** What concerns the whole window: which panels show, the project, and finding things. */
export function TopBar(p: Props) {
  return (
    <header className="bar top">
      {p.project !== null && (
        <>
          <button className="tool" aria-label="Side panel" aria-pressed={p.side} title={tip(p.side ? "Hide the side panel" : "Show the side panel", "toggleSide")} onClick={p.onSide}>
            <Icon name="sidebar" />
          </button>
          <button className="project" title={tip("Open another folder", "open")} onClick={p.onOpen}>
            <Icon name="folder" size={14} /> <strong>{p.project}</strong>
          </button>
        </>
      )}
      <span className="grow" />
      {p.project !== null && (
        <button className="find" title={tip("Go to a file", "goToFile")} onClick={p.onFind}>
          <Icon name="search" size={14} /> <span className="grow left">Go to a file</span> <kbd>{SHORTCUTS.goToFile.keys[0]}</kbd>
        </button>
      )}
      <button className="tool" aria-label="Commands" title={tip("Find any command", "commands")} onClick={p.onCommands}>
        <Icon name="command" />
      </button>
      <button className="tool" aria-label="Keyboard shortcuts" title={tip("Keyboard shortcuts", "shortcuts")} onClick={p.onShortcuts}>
        <Icon name="keyboard" />
      </button>
      <button className="tool" aria-label="Settings" title={tip("Settings", "settings")} onClick={p.onSettings}>
        <Icon name="settings" />
      </button>
      {p.project !== null && p.pdf !== null && (
        <button className="tool" aria-label="PDF" aria-pressed={p.pdf} title={p.pdf ? "Hide the PDF" : "Show the PDF"} onClick={p.onPdf}>
          <Icon name="preview" />
        </button>
      )}
    </header>
  );
}
