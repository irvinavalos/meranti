// Typed wrappers around the Rust commands. Nothing else calls `invoke`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface Entry {
  name: string;
  path: string;
  children: Entry[] | null;
}

export interface ProjectInfo {
  root: string;
  name: string;
  tree: Entry[];
  mainFile: string | null;
}

export interface Diagnostic {
  severity: "error" | "warning" | "info";
  file: string | null;
  line: number | null;
  message: string;
}

export interface CompileResult {
  cancelled: boolean;
  pdf: string | null;
  diagnostics: Diagnostic[];
  log: string;
  millis: number;
  hint: string | null;
}

export type Engine = "tectonic" | "texlive";

export interface Settings {
  engine: Engine;
  main: string | null;
}

/** A line of text in the PDF, in points from the page's top left corner. */
export interface PdfSpot {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SourceSpot {
  file: string;
  line: number;
}

export interface Completion {
  label: string;
  detail: string | null;
  insert: string;
  /** Column on the cursor's line where the inserted text starts. */
  from: number;
}

export interface OutlineItem {
  name: string;
  /** Its label, if it has one. */
  detail: string | null;
  line: number;
  children: OutlineItem[];
}

export const api = {
  compile: () => invoke<CompileResult>("compile"),
  cancelCompile: () => invoke<void>("cancel_compile"),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  /** Both resolve to null if nothing matches, and fail if the PDF has no SyncTeX file. */
  sourceToPdf: (pdf: string, file: string, line: number) =>
    invoke<PdfSpot | null>("source_to_pdf", { pdf, file, line }),
  pdfToSource: (pdf: string, page: number, x: number, y: number) =>
    invoke<SourceSpot | null>("pdf_to_source", { pdf, page, x, y }),
  /** `line` and `column` count from 0. `text` is the file as edited, saved or not. */
  complete: (path: string, text: string, line: number, column: number) =>
    invoke<Completion[]>("complete", { path, text, line, column }),
  outline: (path: string, text: string) => invoke<OutlineItem[]>("outline", { path, text }),
  /** Forget edited text passed to `complete` or `outline`; the file on disk counts again. */
  releaseText: (path: string) => invoke<void>("release_text", { path }),
  startupProject: () => invoke<string | null>("startup_project"),
  openProject: (path: string) => invoke<ProjectInfo>("open_project", { path }),
  listFiles: () => invoke<Entry[]>("list_files"),
  readText: (path: string) => invoke<string>("read_text", { path }),
  readBinary: (path: string) => invoke<ArrayBuffer>("read_binary", { path }),
  /** Resolves to false, writing nothing, if the file no longer matches `expected`. */
  writeText: (path: string, content: string, expected: string | null) =>
    invoke<boolean>("write_text", { path, content, expected }),
  createFile: (path: string) => invoke<void>("create_file", { path }),
  onFilesChanged: (cb: () => void) => listen("files-changed", cb),
};
