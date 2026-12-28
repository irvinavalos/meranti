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

export const api = {
  compile: () => invoke<CompileResult>("compile"),
  cancelCompile: () => invoke<void>("cancel_compile"),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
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
