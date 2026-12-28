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

/** Git commands fail with this instead of plain text. */
export interface GitError {
  message: string;
  /** What git itself said. */
  detail: string | null;
}

export type Change = "added" | "modified" | "deleted" | "renamed";

export interface FileStatus {
  path: string;
  /** Earlier path of a renamed file. */
  from: string | null;
  /** Change that the next commit will contain. */
  staged: Change | null;
  /** Change that it won't. */
  unstaged: Change | null;
  conflict: boolean;
}

export interface GitStatus {
  /** Null when no branch is checked out. */
  branch: string | null;
  /** Short id of the last commit; null before the first one. */
  head: string | null;
  upstream: string | null;
  /** Null if the upstream branch isn't known on this computer. */
  ahead: number | null;
  behind: number | null;
  /** Whether there is any remote to share with. */
  remote: boolean;
  /** A merge, rebase… that was started elsewhere and not finished. */
  unfinished: string | null;
  files: FileStatus[];
  /** Staged files elsewhere in the repository, outside the open project. */
  stagedOutside: number;
  /** Whether git knows the user's name and email. */
  identity: boolean;
  /** Programs the project itself wants git to run, and whether they may. */
  programs: string[];
  allowed: boolean;
}

/** Which two versions of a file to compare. */
export type DiffSource =
  /** From what is staged to the file on disk. */
  | { kind: "unstaged" }
  /** From the last commit to what is staged. */
  | { kind: "staged" }
  /** From the commit before to this one. */
  | { kind: "commit"; id: string };

export interface FileDiff {
  /** Null if the file is new. */
  old: string | null;
  /** Null if the file was deleted. */
  new: string | null;
  /** Not text, or too large to show; both versions are null. */
  binary: boolean;
}

export interface Branch {
  name: string;
  /** The remote it is on, if there is no branch of this name here yet. */
  remote: string | null;
  current: boolean;
}

export interface Commit {
  id: string;
  author: string;
  /** Seconds since 1970. */
  time: number;
  /** Branches and tags at this commit. */
  refs: string[];
  subject: string;
  body: string;
}

export interface CommitFile {
  path: string;
  from: string | null;
  change: Change;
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
  /** Null if the project isn't in a git repository. */
  gitStatus: () => invoke<GitStatus | null>("git_status"),
  gitAllowPrograms: (allow: boolean) => invoke<void>("git_allow_programs", { allow }),
  gitInit: () => invoke<void>("git_init"),
  /** For a renamed file, pass both its paths. */
  gitStage: (paths: string[]) => invoke<void>("git_stage", { paths }),
  gitUnstage: (paths: string[]) => invoke<void>("git_unstage", { paths }),
  /** Stage this text for a file. False, changing nothing, if its staged text is no longer `expected`. */
  gitStageText: (path: string, expected: string, content: string) =>
    invoke<boolean>("git_stage_text", { path, expected, content }),
  gitCommit: (message: string) => invoke<void>("git_commit", { message }),
  gitSetIdentity: (name: string, email: string) => invoke<void>("git_set_identity", { name, email }),
  /** Null if there is no change in the text. `from` is a renamed file's earlier path. */
  gitDiff: (source: DiffSource, path: string, from: string | null) =>
    invoke<FileDiff | null>("git_diff", { source, path, from }),
  /** Most recently used first. */
  gitBranches: () => invoke<Branch[]>("git_branches"),
  gitSwitch: (name: string, remote: string | null) => invoke<void>("git_switch", { name, remote }),
  /** Starts at the current commit; also switches to it. */
  gitCreateBranch: (name: string) => invoke<void>("git_create_branch", { name }),
  /** Fails if that would lose commits. */
  gitDeleteBranch: (name: string) => invoke<void>("git_delete_branch", { name }),
  /** Get new commits from the remote, without changing any file. */
  gitFetch: () => invoke<void>("git_fetch"),
  /** The second half of a pull. If the two sides conflict it fails and changes nothing. */
  gitMergeUpstream: () => invoke<"nothing" | "updated">("git_merge_upstream"),
  gitPush: () => invoke<void>("git_push"),
  /** Connect to an online repository, or correct its address. */
  gitSetRemote: (url: string) => invoke<void>("git_set_remote", { url }),
  /** Stop a running commit, fetch or push. */
  gitStop: () => invoke<void>("git_stop"),
  /** The next 100 commits, newest first; fewer mean there are no more. */
  gitLog: (skip: number) => invoke<Commit[]>("git_log", { skip }),
  gitCommitFiles: (id: string) => invoke<CommitFile[]>("git_commit_files", { id }),
  onFilesChanged: (cb: () => void) => listen("files-changed", cb),
};
