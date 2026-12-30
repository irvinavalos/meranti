// Typed wrappers around the Rust commands. Nothing else calls `invoke`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface Entry {
  name: string;
  path: string;
  children: Entry[] | null;
}

/** Something that can be compiled by itself. */
export interface Document {
  path: string;
  /** The files it takes text from, also through others. */
  parts: string[];
}

export interface ProjectInfo {
  root: string;
  name: string;
  tree: Entry[];
  documents: Document[];
}

export interface Diagnostic {
  severity: "error" | "warning" | "info";
  file: string | null;
  line: number | null;
  message: string;
}

export interface ScriptResult {
  stopped: boolean;
  /** Null if it was killed. */
  code: number | null;
  millis: number;
  /** Folder of the project's own Python environment, if that ran it. */
  environment: string | null;
  /** Files in the project that are new or different. */
  changed: string[];
}

export interface CompileResult {
  cancelled: boolean;
  pdf: string | null;
  diagnostics: Diagnostic[];
  log: string;
  millis: number;
  hint: string | null;
  /** Whether having downloaded common packages might have helped. */
  offerPackages: boolean;
  /** There is no page only because the document has no text yet. */
  empty: boolean;
  /** False if a quick build changed numbering that this PDF doesn't show yet. */
  settled: boolean;
}

export interface PackagesProgress {
  done: number;
  total: number;
  /** What is being downloaded now. */
  name: string;
}

export interface Font {
  name: string;
  /** Whether all letters are equally wide. */
  mono: boolean;
}

export type Engine = "tectonic" | "texlive";

export interface Settings {
  engine: Engine;
  main: string | null;
  /** For checking spelling, like "en-GB"; null leaves it to the app's settings. */
  language: string | null;
  /** Sets of snippets that are on, by their ids; null leaves it to the app's settings. */
  snippets: string[] | null;
}

/** What new projects are made from. */
export interface Template {
  id: string;
  /** Whether it is the user's own. */
  own: boolean;
  name: string;
  about: string;
  /** The text of the main file. */
  main: string;
  /** What it asks for. */
  fields: ("title" | "author" | "course")[];
  snippets: string[] | null;
}

/** Counted like CodeMirror does. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

/** Words that are right though no dictionary has them. */
export interface SpellWords {
  personal: string[];
  project: string[];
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

export interface SearchQuery {
  text: string;
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  /** Asks what each match would become. Null only searches. */
  replacement: string | null;
}

/** What a change of several files does to one of them. */
export interface FileChange {
  path: string;
  old: string;
  new: string;
  edits: TextEdit[];
}

export interface Hit {
  line: number;
  /** Where it starts on the line, counted from 0. */
  column: number;
  length: number;
  /** The line around it, cut if it is long. */
  before: string;
  text: string;
  after: string;
  /** What would replace it. */
  new: string | null;
}

export interface Unsaved {
  text: string;
  /** What was on disk when it was last read or written. */
  saved: string;
}

/** A reference to a label or entry that doesn't exist, or a label nothing refers to. */
export interface ReferenceMark {
  from: number;
  to: number;
  what: "label" | "cite" | "unused";
}

export interface FileHits {
  path: string;
  hits: Hit[];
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

/** A merge, rebase or the like that isn't finished. */
export interface Merge {
  /** "files" are conflicts without anything to finish, as after a stash pop. "am" can't be finished here. */
  kind: "merge" | "rebase" | "cherry-pick" | "revert" | "am" | "files";
  /** Like "Merging draft into main". */
  title: string;
  /** Names of the two sides. */
  yours: string;
  theirs: string;
  /** Suggested message of the merge commit. */
  message: string;
  /** Files that are part of it. Finishing commits them, aborting restores them. */
  touched: string[];
  /** Files whose conflicts have been resolved, and can be opened again. */
  resolved: string[];
  /** Conflicts in files outside the open project. */
  outside: number;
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
  merge: Merge | null;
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

/** Its text is null if it isn't text or is too large to show. */
export interface Version {
  text: string | null;
}

/** With "conflicts", the merge waits until its files are resolved. "nothing" means it was all there already. */
export type MergeStarted = "nothing" | "merged" | "conflicts";

export interface MergeFile {
  /** Names this conflict when saving a draft or resolving. */
  key: string;
  /** Names the file on disk, likewise. */
  disk: string;
  /** Whether the file on disk was changed by something else, such as an editor. */
  edited: boolean;
  draft: string | null;
  /** The versions can't be combined; one has to be chosen. */
  whole: boolean;
  /** Null where the file doesn't exist. */
  base: Version | null;
  yours: Version | null;
  theirs: Version | null;
}

export type Resolution =
  | { kind: "text"; text: string }
  | { kind: "yours" }
  | { kind: "theirs" }
  /** The file as it is on disk. */
  | { kind: "disk" };

export const api = {
  /** The user's own themes; `name` is the file's, without `.css`. */
  listThemes: () => invoke<{ name: string; css: string }[]>("list_themes"),
  /** Returns the new theme's name. */
  /** Returns the names they have now. */
  addThemes: (themes: { name: string; css: string }[]) => invoke<string[]>("add_themes", { themes }),
  /** Both ask the user for the file; null if none was chosen. */
  saveChoices: (name: string, text: string) => invoke<string | null>("save_choices", { name, text }),
  openChoices: () => invoke<string | null>("open_choices"),
  createTheme: (css: string) => invoke<string>("create_theme", { css }),
  openLicences: () => invoke<void>("open_licences"),
  /** Asks GitHub, so only when the user wants to know. */
  checkForUpdates: () => invoke<{ version: string; newer: boolean }>("check_for_updates"),
  openReleases: () => invoke<void>("open_releases"),
  openThemesFolder: () => invoke<void>("open_themes_folder"),
  onThemesChanged: (cb: () => void) => listen("themes-changed", cb),
  listFonts: () => invoke<Font[]>("list_fonts"),
  /** `quick` does a single pass after an earlier build; numbering can be a step behind. */
  /** Without a main file it is up to Rust, which has the message for there being none. */
  compile: (main: string | null, quick: boolean) => invoke<CompileResult>("compile", { main, quick }),
  documents: () => invoke<Document[]>("list_documents"),
  /** The PDF of an earlier build of a document, or null. */
  builtPdf: (main: string) => invoke<string | null>("built_pdf", { main }),
  /** Asks for a place and copies the PDF there. Resolves to that place, or null if there is none. */
  savePdf: (path: string, name: string) => invoke<string | null>("save_pdf", { path, name }),
  /** In the user's own viewer. */
  openPdf: (path: string) => invoke<void>("open_pdf", { path }),
  /** How many files the engine has begun to download for the build that runs. */
  onDownloads: (cb: (files: number) => void) => listen<number>("compile-downloads", (e) => cb(e.payload)),
  cancelCompile: () => invoke<void>("cancel_compile"),
  /** Whether the user lets the scripts of this project run. */
  scriptsAllowed: () => invoke<boolean>("scripts_allowed"),
  allowScripts: (allow: boolean) => invoke<void>("allow_scripts", { allow }),
  /** Resolves when it has ended; `program` is a name or path, without arguments. */
  runScript: (path: string, program: string) => invoke<ScriptResult>("run_script", { path, program }),
  stopScript: () => invoke<void>("stop_script"),
  onScriptOutput: (cb: (text: string) => void) => listen<string>("script-output", (e) => cb(e.payload)),
  /** Takes minutes. `failed` names what couldn't be downloaded. */
  downloadPackages: () => invoke<{ cancelled: boolean; failed: string[] }>("download_packages"),
  cancelPackages: () => invoke<void>("cancel_packages"),
  onPackagesProgress: (cb: (p: PackagesProgress) => void) =>
    listen<PackagesProgress>("packages-progress", (e) => cb(e.payload)),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  /** Both resolve to null if nothing matches, and fail if the PDF has no SyncTeX file. */
  sourceToPdf: (pdf: string, file: string, line: number) =>
    invoke<PdfSpot | null>("source_to_pdf", { pdf, file, line }),
  pdfToSource: (pdf: string, page: number, x: number, y: number) =>
    invoke<SourceSpot | null>("pdf_to_source", { pdf, page, x, y }),
  /** `edited` has the text of files with unsaved changes. Fails if a regular expression isn't valid. */
  search: (query: SearchQuery, edited: Record<string, string>) =>
    invoke<{ files: FileHits[]; more: boolean }>("search", { query, edited }),
  /** Changes of spaces and line breaks that the PDF won't show. `text` has \n between its lines; `indent` is null for tabs. Fails with the reason if the file can't be formatted safely. */
  formatText: (text: string, indent: number | null) => invoke<TextEdit[]>("format_text", { text, indent }),
  /** Languages there is a dictionary for, like "en-US". */
  spellLanguages: () => invoke<string[]>("spell_languages"),
  /** Resolves to the words that are wrong. */
  spellCheck: (language: string, words: string[]) => invoke<string[]>("spell_check", { language, words }),
  spellSuggest: (language: string, word: string) => invoke<string[]>("spell_suggest", { language, word }),
  spellWords: () => invoke<SpellWords>("spell_words"),
  /** These two resolve to the lists as they are afterwards. */
  spellAdd: (word: string, ofProject: boolean) => invoke<SpellWords>("spell_add", { word, ofProject }),
  spellRemove: (word: string, ofProject: boolean) => invoke<SpellWords>("spell_remove", { word, ofProject }),
  /** These two only say what would change. `skip` has matches to leave alone. */
  replaceAll: (query: SearchQuery, skip: { path: string; line: number; column: number }[], edited: Record<string, string>) =>
    invoke<FileChange[]>("replace_all", { query, skip, edited }),
  renameKey: (kind: "label" | "cite", from: string, to: string, edited: Record<string, string>) =>
    invoke<FileChange[]>("rename_key", { kind, from, to, edited }),
  checkReferences: (path: string, edited: Record<string, string>) => invoke<ReferenceMark[]>("check_references", { path, edited }),
  /** `line` and `column` count from 0. `text` is the file as edited, saved or not. */
  complete: (path: string, text: string, line: number, column: number) =>
    invoke<Completion[]>("complete", { path, text, line, column }),
  outline: (path: string, text: string) => invoke<OutlineItem[]>("outline", { path, text }),
  /** Where the label, citation or file at a place is defined, if it is in the project. */
  definition: (path: string, text: string, line: number, column: number) =>
    invoke<SourceSpot | null>("definition", { path, text, line, column }),
  /** A few words about the label or citation at a place. */
  hover: (path: string, text: string, line: number, column: number) =>
    invoke<string | null>("hover", { path, text, line, column }),
  /** Forget edited text passed to `complete` or `outline`; the file on disk counts again. */
  releaseText: (path: string) => invoke<void>("release_text", { path }),
  /** Where new projects go at first. */
  usualFolder: () => invoke<string | null>("usual_folder"),
  /** In the browser. */
  /** Of the web, or for mail. */
  openAddress: (address: string) => invoke<void>("open_address", { address }),
  openManual: () => invoke<void>("open_manual"),
  /** A folder or file that the app was started with. */
  startupPath: () => invoke<string | null>("startup_path"),
  /** The project of a folder or file. `crowded` is one that holds everything, such as the home folder. */
  locateProject: (path: string) => invoke<{ root: string; file: string | null; crowded: boolean }>("locate_project", { path }),
  /** Copies a file to a new folder beside it, and resolves to the path of the copy. */
  giveOwnFolder: (path: string) => invoke<string>("give_own_folder", { path }),
  openProject: (path: string) => invoke<ProjectInfo>("open_project", { path }),
  listFiles: () => invoke<Entry[]>("list_files"),
  readText: (path: string) => invoke<string>("read_text", { path }),
  /** Saves a picture in the project, without replacing any, and gives its path. `beside` is the folder of the main file. */
  addImage: (beside: string, name: string, data: ArrayBuffer) =>
    invoke<string>("add_image", data, { headers: { beside: encodeURIComponent(beside), name: encodeURIComponent(name) } }),
  /** The user's own first. */
  listTemplates: () => invoke<Template[]>("list_templates"),
  /** Resolves to the new folder, `name` in `parent`. Fails if it exists. */
  createProject: (template: Pick<Template, "id" | "own">, parent: string, name: string, values: Record<Template["fields"][number], string>, snippets: string[] | null) =>
    invoke<string>("create_project", { template, parent, name, values, snippets }),
  /** One of the user's own to change; resolves to its folder. */
  copyTemplate: (template: Pick<Template, "id" | "own">, name: string, snippets: string[]) => invoke<string>("copy_template", { template, name, snippets }),
  /** Makes a template of the open project: of all of it, or only the preamble of `main`. */
  saveTemplate: (main: string, name: string, whole: boolean, snippets: string[]) => invoke<void>("save_template", { main, name, whole, snippets }),
  /** The same of the preamble of a file the user picked. Resolves to the template's id. */
  importTemplate: (file: string) => invoke<string>("import_template", { file }),
  /** The text of a file the user picked, with what it loads by \input before the document begins, and the names of the user's own packages it needs. */
  readPreamble: (file: string) => invoke<{ text: string; packages: string[] }>("read_preamble", { file }),
  templateFolder: (id: string) => invoke<string>("template_folder", { id }),
  trashTemplate: (id: string) => invoke<void>("trash_template", { id }),
  /** Text that was never saved, as the app crashed, of the project that is open. */
  lostText: () => invoke<Record<string, Unsaved>>("lost_text"),
  /** Replaces what is kept for after a crash. */
  keepText: (root: string, files: Record<string, Unsaved>) => invoke<void>("keep_text", { root, files }),
  /** The BibTeX entry of a publication, from doi.org. */
  lookUpDoi: (doi: string) => invoke<string>("look_up_doi", { doi }),
  /** Files dropped on the window from elsewhere: where, and their names. `readDropped` reads them by their number. */
  onDropped: (run: (at: { x: number; y: number }, names: string[]) => void) =>
    listen<{ x: number; y: number; names: string[] }>("dropped", ({ payload: { x, y, names } }) => run({ x, y }, names)),
  droppedPath: () => invoke<string | null>("dropped_path"),
  /** Asks the user for files; they then count as dropped. Resolves to their names. */
  chooseFiles: () => invoke<string[]>("choose_files"),
  /** Copies a dropped file to a folder of the project, without replacing any, and gives its path. */
  addDropped: (number: number, folder: string) => invoke<string>("add_dropped", { number, folder }),
  readDropped: (number: number) => invoke<ArrayBuffer>("read_dropped", { number }),
  readBinary: (path: string) => invoke<ArrayBuffer>("read_binary", { path }),
  /** Resolves to false, writing nothing, if the file no longer matches `expected`. */
  writeText: (path: string, content: string, expected: string | null) =>
    invoke<boolean>("write_text", { path, content, expected }),
  /** Also makes the folders in between. Fails if it exists. */
  createEntry: (path: string, folder: boolean) => invoke<void>("create_entry", { path, folder }),
  /** Fails if there is something at `to`. `texts` has the files in it that aren't saved, by their path. */
  duplicateEntry: (from: string, to: string, texts: Record<string, string>) => invoke<void>("duplicate_entry", { from, to, texts }),
  /** Fails if there is something at `to`. */
  renameEntry: (from: string, to: string) => invoke<void>("rename_entry", { from, to }),
  /** Move a file or folder to the system's trash. */
  trashEntry: (path: string) => invoke<void>("trash_entry", { path }),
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
  /** Brings a file back to the last commit; what it is now goes to the trash. */
  gitDiscard: (path: string, from: string | null) => invoke<void>("git_discard", { path, from }),
  gitCommit: (message: string) => invoke<void>("git_commit", { message }),
  gitSetIdentity: (name: string, email: string) => invoke<void>("git_set_identity", { name, email }),
  /** Null if there is no change in the text. `from` is a renamed file's earlier path. */
  gitDiff: (source: DiffSource, path: string, from: string | null) =>
    invoke<FileDiff | null>("git_diff", { source, path, from }),
  /** A file's text in the last commit; null if it isn't in there, or there is no repository. */
  gitCommitted: (path: string) => invoke<string | null>("git_committed", { path }),
  /** Most recently used first. */
  gitBranches: () => invoke<Branch[]>("git_branches"),
  gitSwitch: (name: string, remote: string | null) => invoke<void>("git_switch", { name, remote }),
  /** Starts at the current commit; also switches to it. */
  gitCreateBranch: (name: string) => invoke<void>("git_create_branch", { name }),
  /** Fails if that would lose commits. */
  gitDeleteBranch: (name: string) => invoke<void>("git_delete_branch", { name }),
  /** Get new commits from the remote, without changing any file. */
  gitFetch: () => invoke<void>("git_fetch"),
  /** The second half of a pull. */
  gitMergeUpstream: () => invoke<MergeStarted>("git_merge_upstream"),
  /** Merge another branch into the current one. */
  gitMergeBranch: (name: string, remote: string | null) => invoke<MergeStarted>("git_merge_branch", { name, remote }),
  gitPush: () => invoke<void>("git_push"),
  /** Connect to an online repository, or correct its address. */
  gitSetRemote: (url: string) => invoke<void>("git_set_remote", { url }),
  gitMergeOpen: (path: string) => invoke<MergeFile>("git_merge_open", { path }),
  /** Keep a half-resolved file, also after closing the app. */
  gitMergeDraft: (key: string, disk: string, draft: string) =>
    invoke<void>("git_merge_draft", { key, disk, draft }),
  /** False, changing nothing, if the conflict or the file on disk changed since `gitMergeOpen`. */
  gitMergeResolve: (path: string, { key, disk }: MergeFile, how: Resolution) =>
    invoke<boolean>("git_merge_resolve", { path, key, disk, how }),
  /** Bring back the conflict of a resolved file. */
  gitMergeReopen: (path: string) => invoke<void>("git_merge_reopen", { path }),
  /** Commit the merge, or go on with the rebase, which may bring new conflicts. */
  gitMergeFinish: (message: string) => invoke<"done" | "conflicts">("git_merge_finish", { message }),
  gitMergeAbort: () => invoke<void>("git_merge_abort"),
  /** Stop a running commit, fetch or push. */
  gitStop: () => invoke<void>("git_stop"),
  /** The next 100 commits, newest first; fewer mean there are no more. */
  gitLog: (skip: number) => invoke<Commit[]>("git_log", { skip }),
  gitCommitFiles: (id: string) => invoke<CommitFile[]>("git_commit_files", { id }),
  onFilesChanged: (cb: () => void) => listen("files-changed", cb),
};
