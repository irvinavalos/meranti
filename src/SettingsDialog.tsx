import { useEffect, useState, type ReactNode } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { api, type Engine, type Settings } from "./api";
import { Dialog } from "./Dialog";
import { CHOICES, type EditorOptions } from "./editor/options";
import { Icon } from "./Icon";
import { FontPicker } from "./FontPicker";
import { EDITOR_SIZES, isCorners, isLineSpacing, isRowSpacing, isSide, isTheme, type Side } from "./prefs";
import { ALL_LANGUAGES, LANGUAGES, type Programs } from "./scripts";
import { PreambleSettings, type ProjectParts } from "./PreambleSettings";
import { SnippetSettings } from "./SnippetSettings";
import { keyOf, tip } from "./shortcuts";
import { colourOf } from "./themes";
import type { Appearance } from "./useAppearance";
import type { Packages } from "./usePackages";
import type { Preambles } from "./usePreambles";
import { useChoiceFiles, type ChoiceFiles } from "./useChoiceFiles";
import type { Snippets } from "./useSnippets";
import { languageName, type Spelling } from "./useSpelling";

interface Props {
  section: Section;
  onSection: (section: Section) => void;
  options: EditorOptions;
  spell: Spelling;
  onOption: (change: Partial<EditorOptions>) => void;
  appearance: Appearance;
  vim: boolean;
  onVim: (on: boolean) => void;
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
  snippets: Snippets;
  /** Set of snippets to begin with. */
  snippetSet?: string;
  preambles: Preambles;
  projectParts: ProjectParts | null;
  programs: Programs;
  onPrograms: (next: Programs) => void;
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

function Toggle({ label, note, on, onClick }: { label: string; note?: string; on: boolean; onClick: () => void }) {
  return (
    <Setting label={label} note={note}>
      <button role="switch" aria-checked={on} aria-label={label} className="switch" onClick={onClick} />
    </Setting>
  );
}

/** What the options of `editor/options.ts` are called here. */
const NAMES = {
  numbers: { on: "On", relative: "Relative", off: "Off" },
  ruler: { 0: "None", 72: "Column 72", 80: "Column 80", 100: "Column 100", 120: "Column 120" },
  spaces: { none: "Hidden", trailing: "At the ends of lines", all: "Everywhere" },
  cursor: { line: "Line", block: "Block", underline: "Underline" },
  indent: { "2": "2 spaces", "4": "4 spaces", "8": "8 spaces", tab: "Tab" },
  autosave: { off: "Off", pause: "After a pause", leave: "On leaving the file or window" },
  tabWidth: { 2: "2 columns", 4: "4 columns", 8: "8 columns" },
} satisfies { [K in keyof EditorOptions]?: Record<EditorOptions[K] & (string | number), string> };

export type Section = "look" | "editor" | "snippets" | "preambles" | "pdf" | "scripts" | "project" | "about";

/** The words the user added, each with a button to take it off the list. */
function WordList({ label, words, onRemove }: { label: string; words: string[]; onRemove: (word: string) => void }) {
  if (words.length === 0) return null;
  return (
    <div className="setting">
      <span>{label}</span>
      <ul className="words">
        {words.map((w) => (
          <li key={w}>
            {w}
            <button className="tool" aria-label={`Remove ${w}`} title="Remove from the list" onClick={() => onRemove(w)}><Icon name="close" size={10} /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LanguageOptions({ languages, chosen }: { languages: string[]; chosen: string | null }) {
  const all = chosen === null || languages.includes(chosen) ? languages : [...languages, chosen];
  return all.map((code) => <option key={code} value={code}>{languageName(code)}{languages.includes(code) ? "" : " (missing)"}</option>);
}

function EditorSettings({ options, onOption, spell, look, vim, onVim }: Pick<Props, "options" | "spell" | "onOption" | "vim" | "onVim"> & { look: Appearance }) {
  const choice = (key: keyof typeof NAMES, label: string, note?: string) => (
    <Setting label={label} note={note}>
      <select
        value={options[key]}
        onChange={(e) => onOption({ [key]: CHOICES[key].find((c) => String(c) === e.target.value) })}
      >
        {[...CHOICES[key]].sort((a, b) => Object.keys(NAMES[key]).indexOf(String(a)) - Object.keys(NAMES[key]).indexOf(String(b))).map((c) => (
          <option key={c} value={c}>{(NAMES[key] as Record<string, string>)[c]}</option>
        ))}
      </select>
    </Setting>
  );
  type Switch = { [K in keyof EditorOptions]: EditorOptions[K] extends boolean ? K : never }[keyof EditorOptions];
  const toggle = (key: Switch, label: string, note?: string) => (
    <Toggle label={label} note={note} on={options[key]} onClick={() => onOption({ [key]: !options[key] })} />
  );
  return (
    <>
      <h2>Text</h2>
      <FontPicker label="Font" value={look.editorFont} fonts={look.fonts} mono onChange={look.setEditorFont} />
      <Setting label="Text size">
        <select value={look.editorSize} onChange={(e) => look.setEditorSize(Number(e.target.value))}>
          {EDITOR_SIZES.map((s) => (
            <option key={s} value={s}>{s} px</option>
          ))}
        </select>
      </Setting>
      <Setting label="Line spacing">
        <select value={look.spacing} onChange={(e) => isLineSpacing(e.target.value) && look.setSpacing(e.target.value)}>
          <option value="compact">Compact</option>
          <option value="normal">Normal</option>
          <option value="relaxed">Relaxed</option>
        </select>
      </Setting>
      <Toggle label="Ligatures" note="Joined letters, if the font has them, such as one long dash for ---" on={look.ligatures} onClick={() => look.setLigatures(!look.ligatures)} />
      {toggle("wrap", "Wrap long lines")}
      <h2>Lines and marks</h2>
      {choice("numbers", "Line numbers", "Relative ones count from the cursor's line")}
      {toggle("activeLine", "Highlight the current line")}
      {choice("ruler", "Ruler", "A vertical line at a column")}
      {toggle("guides", "Indentation guides")}
      {toggle("formula", "Show the formula at the cursor", "As it will look, in a box above it")}
      {choice("spaces", "Show spaces and tabs")}
      {toggle("pastEnd", "Scroll past the end", "So that the last line can be at the top")}
      {toggle("minimap", "Minimap", "A small picture of the whole file beside the text")}
      <h2>Cursor and keys</h2>
      {choice("cursor", "Cursor", vim ? "While typing; in Vim's other modes it is a block" : undefined)}
      {toggle("blink", "Blinking cursor")}
      <Toggle label="Vim mode" note="Vim's keys in the editor. :w saves and compiles, :q closes the tab." on={vim} onClick={() => onVim(!vim)} />
      <h2>Typing</h2>
      {choice("indent", "Indent with")}
      {choice("tabWidth", "Width of a tab")}
      {toggle("brackets", "Close brackets", "Typing { adds the } after it")}
      {toggle("linkEnds", "Change \\begin and \\end together", "Typing in the name of one changes the other")}
      {toggle("suggest", "Suggest while typing", `${keyOf("suggest")} suggests either way`)}
      <h2>Spelling</h2>
      {toggle("spelling", "Check spelling", `Right-click a marked word to correct it, or press ${keyOf("spelling")}`)}
      <Setting label="Language" note={
        spell.by === "project" ? `This project has its own: ${languageName(spell.current)}`
        : spell.by === "document" ? (spell.current ? `The open document is in ${languageName(spell.current)}` : "The open document is in a language without a dictionary")
        : "A document that names its language with babel is checked in that one"
      }>
        <select value={spell.language} onChange={(e) => spell.setLanguage(e.target.value)}>
          <option value="">System: {spell.system ? languageName(spell.system) : "no dictionary"}</option>
          <LanguageOptions languages={spell.languages} chosen={spell.language || null} />
        </select>
      </Setting>
      <WordList label="My words" words={spell.words.personal} onRemove={(w) => spell.remove(w, false)} />
      <WordList label="This project's words" words={spell.words.project} onRemove={(w) => spell.remove(w, true)} />
      <h2>References</h2>
      {toggle("references", "Check references", "Marks those to labels and entries that don't exist, and fades labels nothing refers to")}
      <h2>Saving</h2>
      {choice("autosave", "Save by itself", "Without compiling. A file that also changed outside Meranti is never replaced without asking.")}
      <h2>When you save</h2>
      {toggle("trim", "Remove spaces at the ends of lines", "Not when files are saved by themselves")}
      {toggle("format", "Format LaTeX files", "Tidies indentation and blank lines without changing the PDF. Files where that isn't certain stay as they are.")}
      {toggle("finalNewline", "End the file with a line break", "Not when files are saved by themselves")}
    </>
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

function ThemeChoice({ look }: { look: Appearance }) {
  return (
    <div className="themes" role="radiogroup" aria-label="Theme">
      {look.themes.map((t) => (
        <button key={t.id} role="radio" aria-checked={t === look.theme} title={t.name} onClick={() => look.setThemeId(t.id)}>
          <span className="swatch" style={{ background: colourOf(t, "shell"), borderColor: colourOf(t, "border") }}>
            <span style={{ background: colourOf(t, "bg"), borderColor: colourOf(t, "border") }}>
              <i style={{ width: "45%", background: colourOf(t, "syn-style") }} />
              <i style={{ width: "80%", background: colourOf(t, "text") }} />
              <i style={{ width: "55%", background: colourOf(t, "syn-command") }} />
              <i style={{ width: "30%", background: colourOf(t, "accent") }} />
            </span>
          </span>
          <span className="name">{t.name}</span>
        </button>
      ))}
    </div>
  );
}

/** Meranti asks for a newer version only here, when told to. */
function Updates({ version }: { version: string }) {
  const [checking, setChecking] = useState(false);
  const [latest, setLatest] = useState<{ version: string; newer: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const check = () => {
    setChecking(true);
    setLatest(null);
    setError(null);
    api.checkForUpdates().then(setLatest, (e) => setError(String(e))).finally(() => setChecking(false));
  };
  return (
    <div className="setting">
      <span className="grow">
        Updates
        <span className="note" role="status">
          {checking
            ? "Asking GitHub…"
            : latest?.newer
              ? `Meranti ${latest.version} is out; you have ${version}. Its page has the files, and the README tells how to install them.`
              : latest
                ? "You have the newest version."
                : !error && "Asks GitHub for the newest version. Meranti never does this by itself."}
        </span>
        {error && <span className="note error" role="alert">{error}</span>}
      </span>
      {(latest?.newer || error) && (
        <button className="outlined" onClick={() => void api.openReleases().catch((e) => setError(String(e)))}>Open the release page</button>
      )}
      {!latest?.newer && (
        <button className="outlined" disabled={checking} onClick={check}>{latest || error ? "Check again" : "Check for updates"}</button>
      )}
    </div>
  );
}

function FileSettings({ files }: { files: ChoiceFiles }) {
  return (
    <div className="setting">
      <span className="grow">
        Settings as a file
        <span className="note">For another computer: these settings and shortcuts, with your snippets, preambles, themes and words</span>
      </span>
      <button className="outlined" onClick={() => void files.load()}>Load…</button>
      <button className="outlined" onClick={() => void files.save()}>Save…</button>
    </div>
  );
}

function About() {
  const [version, setVersion] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void getVersion().then(setVersion, console.error), []);
  return (
    <>
      <Setting label={`Meranti ${version}`} note="Free to use, change and pass on, without conditions (0BSD)">{null}</Setting>
      <Updates version={version} />
      <Setting label="Manual" note="What Meranti can do, in your browser">
        <button className="outlined" onClick={() => void api.openManual().catch((e) => setError(String(e)))}>Open the manual</button>
      </Setting>
      <Setting label="Licences" note="Of the programs, fonts, dictionaries and libraries that come with Meranti, and where their source is">
        <button className="outlined" onClick={() => void api.openLicences().catch((e) => setError(String(e)))}>Show the files</button>
      </Setting>
      {error && <p className="note error" role="alert">{error}</p>}
    </>
  );
}

/** What runs scripts, and whether those of this project may run. */
function ScriptSettings({ programs, onPrograms, project }: { programs: Programs; onPrograms: (next: Programs) => void; project: string | null }) {
  const [allowed, setAllowed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (project !== null) api.scriptsAllowed().then(setAllowed, (e) => setError(String(e)));
  }, [project]);
  const allow = (next: boolean) => api.allowScripts(next).then(() => setAllowed(next), (e) => setError(String(e)));
  return (
    <>
      <p className="note">
        Open a script and press {keyOf("runScript") || "Run"}. It runs in the project folder, and the PDF is updated if it changed any files. Meranti never runs one by itself.
      </p>
      {ALL_LANGUAGES.map((l) => (
        <Setting key={l} label={LANGUAGES[l].name} note={l === "python" ? "A .venv folder in the project goes first, unless you name a program here" : undefined}>
          <input
            type="text"
            spellCheck={false}
            aria-label={`Program for ${LANGUAGES[l].name}`}
            placeholder={LANGUAGES[l].program}
            value={programs[l] ?? ""}
            onChange={(e) => onPrograms({ ...programs, [l]: e.target.value })}
          />
        </Setting>
      ))}
      <p className="note">The name of a program, or the path to it, without options.</p>
      {project !== null && <Toggle label={`Allow the scripts in ${project}`} note="A script can do anything you can do on this computer, so only allow those you trust" on={allowed} onClick={() => void allow(!allowed)} />}
      {error && <p className="note error" role="alert">{error}</p>}
    </>
  );
}

const intoView = (e: HTMLElement | null) => e?.scrollIntoView({ block: "nearest" });

export function SettingsDialog(p: Props) {
  const { settings, packages, appearance: look } = p;
  useEffect(look.loadFonts, [look.loadFonts]);
  const { progress } = packages;
  const files = useChoiceFiles(p.spell.reread);
  const sections: [Section, string][] = [["look", "Appearance"], ["editor", "Editor"], ["snippets", "Snippets"], ["preambles", "Preambles"], ["pdf", "PDF and compiling"], ["scripts", "Scripts"]];
  if (p.projectName !== null) sections.push(["project", p.projectName]);
  sections.push(["about", "About"]);
  const section = sections.some(([id]) => id === p.section) ? p.section : "look";
  const missing = settings?.main && !p.texFiles.includes(settings.main) ? settings.main : null;
  return (
    <Dialog
      title="Settings"
      onClose={p.onClose}
      aside={
        <div className="section-tabs" role="tablist" aria-label="Sections" aria-orientation="vertical">
          {sections.map(([id, name]) => (
            <button key={id} role="tab" aria-selected={id === section} onClick={() => p.onSection(id)}>{name}</button>
          ))}
          <button className="shortcuts-link" title={tip("Keyboard shortcuts", "shortcuts")} onClick={p.onShortcuts}>Keyboard shortcuts</button>
        </div>
      }
    >
      {section === "look" && <>
      <ThemeChoice look={look} />
      {look.missing && <p className="note">The theme “{look.missing}” is no longer in the themes folder.</p>}
      <div className="actions">
        <button className="outlined" title="Makes a CSS file with these colours for you to change" onClick={look.newTheme}>New theme from this one</button>
        <button className="outlined" onClick={look.openFolder}>Open themes folder</button>
      </div>
      {look.error && <p className="note error" role="alert">{look.error}</p>}
      <Setting label="Light or dark">
        <select value={look.mode} onChange={(e) => isTheme(e.target.value) && look.setMode(e.target.value)}>
          <option value="system">Same as system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </Setting>
      <FontPicker label="Interface font" value={look.uiFont} fonts={look.fonts} onChange={look.setUiFont} />
      <Setting label="Row spacing" note="In the file list and other lists">
        <select value={look.rows} onChange={(e) => isRowSpacing(e.target.value) && look.setRows(e.target.value)}>
          <option value="compact">Compact</option>
          <option value="normal">Normal</option>
          <option value="roomy">Roomy</option>
        </select>
      </Setting>
      <Setting label="Corners">
        <select value={look.corners} onChange={(e) => isCorners(e.target.value) && look.setCorners(e.target.value)}>
          <option value="round">Default</option>
          <option value="slight">Slightly round</option>
          <option value="square">Square</option>
        </select>
      </Setting>
      <Toggle label="Animations" note="Buttons fade when the pointer is over them, and arrows turn" on={look.animations} onClick={() => look.setAnimations(!look.animations)} />
      <Toggle label="Outlined status bar" note="A line around each button along the bottom" on={look.pills} onClick={() => look.setPills(!look.pills)} />
      </>}
      {section === "editor" && <EditorSettings options={p.options} onOption={p.onOption} spell={p.spell} look={look} vim={p.vim} onVim={p.onVim} />}
      {section === "snippets" && <SnippetSettings of={p.snippets} files={files} first={p.snippetSet} project={settings && p.projectName} needs={p.options.needs} onNeeds={(needs) => p.onOption({ needs })} />}
      {section === "pdf" && <>
      <Setting label="PDF position">
        <PdfPlace value={p.pdf} onChange={p.onPdf} />
      </Setting>
      <Toggle label="Live compile" note="Save and compile shortly after you stop typing" on={p.live} onClick={p.onLive} />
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
      </>}
      {section === "scripts" && <ScriptSettings programs={p.programs} onPrograms={p.onPrograms} project={p.projectName} />}
      {section === "preambles" && <PreambleSettings of={p.preambles} files={files} project={p.projectParts} />}
      {section === "about" && <><FileSettings files={files} /><About /></>}
      {files.note && <p ref={intoView} className={files.note.bad ? "note error" : "note"} role={files.note.bad ? "alert" : "status"}>{files.note.text}</p>}
      {section === "project" && (
        <>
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
                  <option value="">The document that is open</option>
                  {missing && <option value={missing}>{missing} (missing)</option>}
                  {p.texFiles.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </Setting>
              <Setting label="Spelling" note="The language this project is written in">
                <select value={settings.language ?? ""} onChange={(e) => p.onSettings({ ...settings, language: e.target.value || null })}>
                  <option value="">What the document says, or else the editor settings</option>
                  <LanguageOptions languages={p.spell.languages} chosen={settings.language} />
                </select>
              </Setting>
              <p className="note">Kept in the project, in meranti.toml.</p>
            </>
          ) : (
            <p className="note">This project's settings can't be read. Correct meranti.toml (underleaf.toml in older projects), then open the project again.</p>
          )}
        </>
      )}
    </Dialog>
  );
}
