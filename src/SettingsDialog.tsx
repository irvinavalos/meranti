import type { ReactNode } from "react";
import type { Engine, Settings } from "./api";
import { Dialog } from "./Dialog";
import { EDITOR_SIZES, isSide, isTheme, type Side, type Theme } from "./prefs";
import { tip } from "./shortcuts";
import type { Packages } from "./usePackages";

interface Props {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  editorSize: number;
  onEditorSize: (size: number) => void;
  live: boolean;
  onLive: () => void;
  pdf: Side | "hidden";
  onPdf: (place: Side | "hidden") => void;
  packages: Packages;
  /** Null without a project, or if its settings can't be read. */
  settings: Settings | null;
  onSettings: (next: Settings) => void;
  /** Files that could be the main file. */
  texFiles: string[];
  projectName: string | null;
  onShortcuts: () => void;
  onClose: () => void;
}

function Setting({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <label className="setting">
      <span className="grow">
        {label}
        {note && <span className="note">{note}</span>}
      </span>
      {children}
    </label>
  );
}

export function PdfPlace({ value, onChange }: { value: Side | "hidden"; onChange: (place: Side | "hidden") => void }) {
  return (
    <select
      aria-label="PDF position"
      value={value}
      onChange={(e) => onChange(isSide(e.target.value) ? e.target.value : "hidden")}
    >
      <option value="left">PDF on left</option>
      <option value="right">PDF on right</option>
      <option value="hidden">PDF hidden</option>
    </select>
  );
}

export function EngineChoice({ value, onChange }: { value: Engine; onChange: (engine: Engine) => void }) {
  return (
    <select aria-label="LaTeX engine" value={value} onChange={(e) => onChange(e.target.value as Engine)}>
      <option value="tectonic">Built-in engine</option>
      <option value="texlive">TeX Live</option>
    </select>
  );
}

export function SettingsDialog(p: Props) {
  const { settings, packages } = p;
  const { progress } = packages;
  const missing = settings?.main && !p.texFiles.includes(settings.main) ? settings.main : null;
  return (
    <Dialog title="Settings" onClose={p.onClose}>
      <h2>This computer</h2>
      <Setting label="Theme">
        <select value={p.theme} onChange={(e) => isTheme(e.target.value) && p.onTheme(e.target.value)}>
          <option value="system">Same as system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </Setting>
      <Setting label="Editor text size">
        <select value={p.editorSize} onChange={(e) => p.onEditorSize(Number(e.target.value))}>
          {EDITOR_SIZES.map((s) => (
            <option key={s} value={s}>{s} px</option>
          ))}
        </select>
      </Setting>
      <Setting label="PDF position">
        <PdfPlace value={p.pdf} onChange={p.onPdf} />
      </Setting>
      <Setting label="Live compile" note="Save and compile shortly after you stop typing">
        <button role="switch" aria-checked={p.live} aria-label="Live compile" className="switch" onClick={p.onLive} />
      </Setting>
      <div className="setting">
        <span className="grow">
          Packages for working offline
          <span className="note" role="status">
            {progress
              ? `Downloading: ${progress.name}${progress.done === 0 ? " (the longest part)" : ""}`
              : packages.ready
                ? "Downloaded. The built-in engine can compile most documents without a connection."
                : "Downloads what most documents need, for the built-in engine. About 80 MB; takes a few minutes."}
          </span>
          {progress && <progress aria-label="Download" value={progress.done} max={progress.total} />}
          {packages.error && <span className="note error" role="alert">{packages.error}</span>}
        </span>
        <button className="outlined" onClick={progress ? packages.stop : packages.download}>
          {progress ? "Stop" : packages.ready ? "Check again" : "Download"}
        </button>
      </div>
      <button className="link" onClick={p.onShortcuts}>{tip("Keyboard shortcuts", "shortcuts")}</button>
      {p.projectName !== null && (
        <>
          <h2>{p.projectName}</h2>
          {settings ? (
            <>
              <Setting label="LaTeX engine" note="The built-in engine needs no setup. TeX Live has to be installed.">
                <EngineChoice value={settings.engine} onChange={(engine) => p.onSettings({ ...settings, engine })} />
              </Setting>
              <Setting label="Main file" note="The file that gets compiled">
                <select
                  value={settings.main ?? ""}
                  onChange={(e) => p.onSettings({ ...settings, main: e.target.value || null })}
                >
                  <option value="">Find automatically</option>
                  {missing && <option value={missing}>{missing} (missing)</option>}
                  {p.texFiles.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </Setting>
              <p className="note">Kept in the project, in underleaf.toml.</p>
            </>
          ) : (
            <p className="note">This project's settings can't be read. Correct underleaf.toml, then open the project again.</p>
          )}
        </>
      )}
    </Dialog>
  );
}
