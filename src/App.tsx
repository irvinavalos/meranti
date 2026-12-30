import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isolateHistory } from "@codemirror/commands";
import { ChangeSet, Text, type EditorState, type StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask } from "@tauri-apps/plugin-dialog";
import { pick } from "./pick";
import { api, type CompileResult, type Diagnostic, type Document, type Entry, type FileChange, type OutlineItem, type PdfSpot, type ProjectInfo, type Settings } from "./api";
import { isChanged, makeBuffer, replaceText, setSaved, type Buffer } from "./buffer";
import { doiOf, keyFor, keysIn, parseEntry, withKey, type Written } from "./bibtex";
import { CitationDialog } from "./CitationDialog";
import { CountDialog } from "./CountDialog";
import { Crumbs } from "./Crumbs";
import { Divider } from "./Divider";
import { countDocument, countWords, includes } from "./editor/count";
import { EDITOR_COMMANDS } from "./editor/keys";
import { keyAt, type Key } from "./editor/keyAt";
import { insertFigure, takesPictures, typeOf, usable } from "./editor/figure";
import { setDefinitions } from "./editor/formula";
import { goFrom, links } from "./editor/links";
import { headingsAt, structureOf, type Heading } from "./editor/structure";
import { changeMarks, compareWith } from "./editor/changes";
import { showProblems as markProblems } from "./editor/problems";
import { readOptions, setOptions, tidy, type EditorOptions } from "./editor/options";
import { cursorPlace, placeOf } from "./editor/place";
import { references, setReferences } from "./editor/references";
import { misspelledAt, spelling, type Misspelled } from "./editor/spelling";
import { setVim, vimActions, vimWants } from "./editor/vim";
import { createEditorState, docText } from "./editor/setup";
import { canInsert, insertionOf, isTable } from "./editor/insertFile";
import { documentLanguage } from "./spokenLanguage";
import { noticesPasted, rowsIn, tableOf, type Pasted, type Rows } from "./editor/pasted";
import { insertSnippet, preview, whenInserted, type Snippet } from "./editor/snippets";
import { chooseMain, passedOver } from "./documents";
import { doubts, pdfName } from "./handIn";
import { FileTree } from "./FileTree";
import type { Shown } from "./git/DiffView";
import { GitPanel } from "./git/GitPanel";
import { useGit } from "./git/useGit";
import { FileIcon, Icon } from "./Icon";
import { DEFAULT_SIZES, MIN_SIDE, EDGE, fitPanes, isSizes } from "./layout";
import { Jumps, type Place } from "./jumps";
import { MenuList } from "./MenuList";
import { NewProjectDialog } from "./NewProjectDialog";
import { Outline } from "./Outline";
import { Palette, type Command } from "./Palette";
import { canName, changesFor } from "./moves";
import { folderOf, isWithin, joinPath, movedPath } from "./paths";
import { DEFAULT_EDITOR_SIZE, EDITOR_SIZES, isBoolean, isRecord, isSide, isSideTab, usePref, type Side, type SideTab } from "./prefs";
import { IS_PICTURE, Picture } from "./Picture";
import { insertions, live as withoutComments, missing, needsOf, readPreamble } from "./preamble";
import { clashesOf, pathOf, placesFor, rolesOf, sameText, usedIn, withoutPart, type Part } from "./preambleParts";
import { ProblemsPanel } from "./ProblemsPanel";
import { LANGUAGES, addOutput, languageOf, programOf, readPrograms } from "./scripts";
import { ScriptPanel, failed, outcome, type ScriptRun } from "./ScriptPanel";
import { keepSession, openedProject, recentProjects } from "./session";
import { Welcome } from "./Welcome";
import { RenameKeyDialog, extent } from "./RenameKeyDialog";
import { SnippetButton, SnippetMenu } from "./SnippetMenu";
import { SaveTemplateDialog } from "./SaveTemplateDialog";
import { SearchPanel, type SearchFor } from "./SearchPanel";
import { TopBar } from "./TopBar";
import { CursorButton, VimMode } from "./StatusCursor";
import { SettingsDialog, type Section } from "./SettingsDialog";
import { PALETTE_ONLY, SHORTCUTS, keyOf, matches, readChanges, setShortcuts, tip, type ShortcutId } from "./shortcuts";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { useAppearance } from "./useAppearance";
import { usePackages } from "./usePackages";
import { usePreambles } from "./usePreambles";
import { useSnippets } from "./useSnippets";
import { useSpelling } from "./useSpelling";

// Loaded after the window has drawn; together they are most of the program.
const PdfPane = lazy(() => import("./pdf/PdfPane").then((m) => ({ default: m.PdfPane })));
const DiffView = lazy(() => import("./git/DiffView").then((m) => ({ default: m.DiffView })));
const MergeView = lazy(() => import("./merge/MergeView").then((m) => ({ default: m.MergeView })));

/** What messages call a table that was made from pasted text. */
const TABLE = "the table";

const IS_LATEX = /\.(tex|ltx)$/i;

/** How long typing must pause before a live compile. */
const LIVE_DELAY = 800;
/** Live compile does quick builds once a full one takes longer than this. */
const SLOW_BUILD = 3000;
/** The same, before saving by itself. */
const SAVE_DELAY = 1000;
const OUTLINE_DELAY = 400;
/** How often unsaved text is copied for after a crash. */
const KEEP_DELAY = 2000;

/** Files that make sense in the editor or the PDF pane; all others are only in the file list. */
const OPENABLE = /(\.(tex|ltx|bib|sty|cls|bst|bbx|cbx|def|cfg|clo|tikz|pgf|txt|md|csv|dat|toml|py|r|jl|m|pdf|png|jpe?g|gif|webp|bmp|svg)|(^|\/)[^.]+|(^|\/)\.git(ignore|attributes))$/i;



const pathsIn = (entries: Entry[]): Set<string> =>
  new Set(entries.flatMap((e) => (e.children ? [...pathsIn(e.children)] : [e.path])));

/** What came out of compiling a document. */
interface Build {
  result: CompileResult;
  /** Not only one quick pass. */
  full: boolean;
  /** Of the files it was made from. */
  version: number;
  /** Whether a full one took long. */
  slow: boolean;
  /** The last good PDF. */
  pdf: string | null;
}

export default function App() {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [tree, setTree] = useState<Entry[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [dirty, setDirty] = useState<ReadonlySet<string>>(new Set());
  const [pdf, setPdf] = useState<{ path: string; data: ArrayBuffer } | null>(null);
  /** Place in the PDF to scroll to; a new object each time. */
  const [spot, setSpot] = useState<PdfSpot | null>(null);
  /** A new object each time the user wants to search in the PDF. */
  const [findInPdf, setFindInPdf] = useState<object | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Something that worked, in a few words, and how to take it back. */
  const [done, setDone] = useState<{ text: string; undo?: () => Promise<void>; act?: { label: string; run: () => Promise<void> } } | null>(null);
  /** Being renamed. */
  const [renaming, setRenaming] = useState<Key | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [compiling, setCompiling] = useState(false);
  /** Files that the build that runs had to download so far. */
  const [downloads, setDownloads] = useState(0);
  useEffect(() => {
    const listening = api.onDownloads(setDownloads);
    return () => void listening.then((stop) => stop());
  }, []);
  /** Files were saved since the last build started. */
  const [unbuilt, setUnbuilt] = useState(false);
  const [result, setResult] = useState<CompileResult | null>(null);
  /** Null while a newly shown file is being read. */
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  const [showOutline, setShowOutline] = usePref("outline", true, isBoolean);
  const [sideTab, setSideTab] = usePref<SideTab>("side.tab", "files", isSideTab);
  const [sideShown, setSideShown] = usePref("side.shown", true, isBoolean);
  /** Headings that the cursor is under. */
  const [crumbs, setCrumbs] = useState<Heading[]>([]);
  /** What the palette starts with; null while it is closed. */
  const [palette, setPalette] = useState<string | null>(null);
  const [searchFor, setSearchFor] = useState<SearchFor | null>(null);
  /** Changes shown in place of the editor. */
  const [diff, setDiff] = useState<Shown | null>(null);
  /** Path of a picture shown in place of the editor. */
  const [picture, setPicture] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  /** The last script that was run, or is running. */
  const [script, setScript] = useState<ScriptRun | null>(null);
  const [showScript, setShowScript] = useState(false);
  const [storedPrograms, storePrograms] = usePref<Record<string, unknown>>("scripts.programs", {}, isRecord);
  const programs = useMemo(() => readPrograms(storedPrograms), [storedPrograms]);
  const [pdfSide, setPdfSide] = usePref<Side>("pdf.side", "right", isSide);
  const [pdfShown, setPdfShown] = usePref("pdf.shown", true, isBoolean);
  const appearance = useAppearance();
  const [storedOptions, storeOptions] = usePref<Record<string, unknown>>("editor.options", {}, isRecord);
  const options = useMemo(() => readOptions(storedOptions), [storedOptions]);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const setOption = (change: Partial<EditorOptions>) => storeOptions({ ...options, ...change });
  const [vim, setVimOn] = usePref("editor.vim", false, isBoolean);
  const [storedKeys, storeKeys] = usePref<Record<string, unknown>>("shortcuts", {}, isRecord);
  /** Before anything below is drawn with them. */
  const keys = useMemo(() => {
    const read = readChanges(storedKeys);
    setShortcuts(read);
    return read;
  }, [storedKeys]);
  /** Shown over the app. */
  const [panel, setPanel] = useState<"settings" | "shortcuts" | "count" | "citation" | "new" | "template" | null>(null);
  const [section, setSection] = useState<Section>("look");
  /** Set of snippets that the settings begin with. */
  const [snippetSet, setSnippetSet] = useState<string>();
  const [showSets, setShowSets] = useState(false);
  const openSettings = (at: Section, set?: string) => (setSection(at), setSnippetSet(set), setPanel("settings"));
  const packages = usePackages();
  /** A misspelled word the user asked about, and what it could be. */
  const [asked, setAsked] = useState<{ word: Misspelled; found: string[] } | null>(null);
  const [live, setLive] = usePref("live", false, isBoolean);
  /** File that couldn't be saved without asking, because it also changed on disk. */
  const [conflict, setConflict] = useState<string | null>(null);
  const [sizes, setSizes] = usePref("panes", DEFAULT_SIZES, isSizes);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const buffers = useRef(new Map<string, Buffer>());
  const activeRef = useRef<string | null>(null);
  /** Tabs that were closed, the last at the end, with the place of the cursor. */
  const closed = useRef<Place[]>([]);
  const pdfPath = useRef<string | null>(null);
  pdfPath.current = pdf?.path ?? null;
  /** What the last build found, for marking lines in every open file. */
  const problems = useRef<readonly Diagnostic[]>([]);
  const liveRef = useRef(live);
  liveRef.current = live;
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const pictureRef = useRef(picture);
  pictureRef.current = picture;
  /** Whether something is shown in place of the editor. */
  const covered = useRef(false);
  covered.current = diff !== null || picture !== null;
  useEffect(() => {
    if (diff) setPicture(null);
  }, [diff]);
  const projectRef = useRef(project);
  projectRef.current = project;
  /** These two are ahead of what is drawn, for a build that starts right after a change. */
  const settingsRef = useRef(settings);
  const documentsRef = useRef(documents);
  const keepSettings = useCallback((next: Settings | null) => setSettings((settingsRef.current = next)), []);
  const keepDocuments = useCallback((next: Document[]) => setDocuments((documentsRef.current = next)), []);
  /** What is compiled and shown as a PDF. */
  const mainRef = useRef<string | null>(null);
  const main = project ? chooseMain(documents, settings?.main ?? null, active, mainRef.current) : null;
  mainRef.current = main;
  /** The last build of each document. */
  const builds = useRef(new Map<string, Build>());
  /** Goes up whenever a file changes. */
  const version = useRef(0);
  const liveTimer = useRef(0);
  const liveCompile = useRef<() => Promise<void>>(async () => {});
  const saveTimer = useRef(0);
  /** Saves without asking anything, if the user wants that. */
  const autosave = useRef<() => Promise<void>>(async () => {});
  const savesItself = () => liveRef.current || optionsRef.current.autosave !== "off";

  const fail = useCallback((e: unknown) => setMessage(String(e)), []);
  /** Says what to do first. Unlike a failure, it goes by itself once the user does something: see `dropAdvice`. */
  const advice = useRef<string | null>(null);
  const advise = useCallback((text: string) => setMessage((advice.current = text)), []);
  const dropAdvice = useCallback(() => setMessage((m) => (m === advice.current ? null : m)), []);
  useEffect(() => void (done && dropAdvice()), [done, dropAdvice]);

  /** The language that the preamble names, if any. */
  const [documentSpeaks, setDocumentSpeaks] = useState<string | null>(null);
  const spell = useSpelling(options.spelling, settings?.language ?? null, documentSpeaks, tree, fail);
  const addPictures = useRef<(files: File[]) => Promise<void>>(async () => {});
  addPictures.current = async (files) => {
    const [root, place] = [projectRef.current?.root, activeRef.current];
    const main = mainRef.current ?? "";
    const beside = main.slice(0, Math.max(0, main.lastIndexOf("/")));
    const added: string[] = [];
    for (const file of files) {
      try {
        added.push(await api.addImage(beside, file.name, await usable(file)));
      } catch (e) {
        fail(e instanceof Error ? e.message : e);
      }
    }
    if (added.length === 0 || projectRef.current?.root !== root) return;
    // The user may have gone elsewhere meanwhile.
    if (view.current && activeRef.current === place) insertFigure(view.current, added.map((p) => (beside ? p.slice(beside.length + 1) : p)));
    setTree(await api.listFiles());
    const load = { text: "graphicx|beamer|tikz|pgfplots", matchCase: true, wholeWord: false, regex: true, replacement: null };
    const { files: found } = await api.search(load, editedTexts());
    const hint = found.length > 0 ? "" : " To show it, the preamble needs \\usepackage{graphicx}.";
    setDone({ text: `Added ${added.join(", ")}.${hint}` });
  };
  /** Copies files that were dropped or chosen to a folder of the project. */
  const addFiles = async (names: string[], folder: string) => {
    const root = projectRef.current?.root;
    const added: string[] = [];
    let problem: unknown = null;
    for (const i of names.keys()) await api.addDropped(i, folder).then((p) => added.push(p), (e) => (problem = e));
    if (projectRef.current?.root !== root) return;
    if (problem) fail(problem);
    if (added.length === 0) return;
    setTree(await api.listFiles());
    keepDocuments(await api.documents());
    setDone({ text: `Added ${added.join(", ")}.` });
  };
  const chooseFiles = (folder: string) => void api.chooseFiles().then((names) => addFiles(names, folder)).catch(fail);
  const drop = useRef<(at: { x: number; y: number }, names: string[]) => Promise<void>>(async () => {});
  drop.current = async (at, names) => {
    const v = view.current;
    const path = activeRef.current;
    if (!projectRef.current) {
      const dropped = await api.droppedPath();
      return dropped ? openPathRef.current(dropped) : undefined;
    }
    const under = document.elementFromPoint(at.x, at.y);
    const intoText = v && path && !covered.current && IS_LATEX.test(path) && v.dom.contains(under) && names.every((n) => /\.(png|jpe?g|pdf|gif|webp|bmp|svg)$/i.test(n));
    if (!intoText) return addFiles(names, under?.closest<HTMLElement>(".tree [data-folder]")?.dataset.folder ?? "");
    v.dispatch({ selection: { anchor: v.posAtCoords(at) ?? v.state.selection.main.head } });
    try {
      const files = await Promise.all(names.map(async (name, i) => new File([await api.readDropped(i)], name, { type: typeOf(name) })));
      await addPictures.current(files);
    } catch (e) {
      fail(e);
    }
  };
  useEffect(() => {
    const listening = api.onDropped((at, names) => void drop.current(at, names));
    return () => void listening.then((stop) => stop());
  }, []);
  const askSpelling = useRef<(word: Misspelled | null) => void>(() => {});
  askSpelling.current = (word) => {
    if (options.spelling && !spell.current) return advise("There is no dictionary for the language of this document. The settings have those that there are, under Editor.");
    if (!word) return advise(options.spelling ? "The word at the cursor isn't marked as misspelled." : "Checking spelling is off. Turn it on in Settings, under Editor.");
    api.spellSuggest(spell.current, word.text).then((found) => setAsked({ word, found }), fail);
  };
  const correct = ({ word }: { word: Misspelled }, right: string) => {
    const v = view.current;
    if (v?.state.sliceDoc(word.from, word.to) !== word.text) return;
    v.dispatch({ changes: { from: word.from, to: word.to, insert: right }, selection: { anchor: word.from + right.length }, userEvent: "input.spelling" });
    v.focus();
  };

  /** Latest state of a buffer; the visible one lives in the view. */
  const stateOf = useCallback((path: string): EditorState | undefined => {
    if (path === activeRef.current && view.current) return view.current.state;
    return buffers.current.get(path)?.state;
  }, []);

  const isDirty = useCallback(
    (path: string) => {
      const state = stateOf(path);
      const buffer = buffers.current.get(path);
      return state !== undefined && buffer !== undefined && isChanged(state, buffer);
    },
    [stateOf],
  );

  const refreshDirty = useCallback(() => {
    const next = new Set([...buffers.current.keys()].filter(isDirty));
    setDirty((prev) =>
      prev.size === next.size && [...next].every((p) => prev.has(p)) ? prev : next,
    );
  }, [isDirty]);

  const keepTimer = useRef(0);
  /** The project whose unsaved text is kept; null while one is being opened or closed. */
  const keepFor = useRef<string | null>(null);
  const keepSoon = useCallback(() => {
    if (keepTimer.current) return;
    keepTimer.current = window.setTimeout(() => {
      keepTimer.current = 0;
      const root = keepFor.current;
      if (!root) return;
      const unsaved = [...buffers.current].filter(([path]) => isDirty(path));
      const files = Object.fromEntries(unsaved.map(([path, { saved }]) => [path, { text: docText(stateOf(path)!), saved }]));
      api.keepText(root, files).catch(console.error);
    }, KEEP_DELAY);
  }, [isDirty, stateOf]);
  useEffect(keepSoon, [dirty, keepSoon]);
  /** The user is done with the project, and has saved or given up everything. */
  const keepNothing = async () => {
    const root = keepFor.current;
    keepFor.current = null;
    if (root) await api.keepText(root, {}).catch(console.error);
  };

  const diskQueue = useRef<Promise<unknown>>(Promise.resolve());
  /** Run saves and reloads one at a time, so neither acts on a stale read. */
  const queued = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const run = diskQueue.current.then(job);
    diskQueue.current = run.catch(() => {});
    return run;
  }, []);

  const outlineTimer = useRef(0);
  const refreshOutline = useCallback((delay = 0) => {
    clearTimeout(outlineTimer.current);
    outlineTimer.current = window.setTimeout(async () => {
      const path = activeRef.current;
      const state = path && stateOf(path);
      if (!state || !/\.(tex|ltx|bib)$/i.test(path)) return setOutline([]);
      try {
        const items = await api.outline(path, docText(state));
        if (path === activeRef.current) setOutline(items);
      } catch (e) {
        console.error(e); // A stale outline is better than an interruption.
      }
    }, delay);
  }, [stateOf]);

  const onEdit = useCallback(() => {
    dropAdvice();
    refreshDirty();
    keepSoon();
    refreshOutline(OUTLINE_DELAY);
    if (!liveRef.current) {
      clearTimeout(saveTimer.current);
      if (optionsRef.current.autosave === "pause") saveTimer.current = window.setTimeout(() => void autosave.current(), SAVE_DELAY);
      return;
    }
    clearTimeout(liveTimer.current);
    liveTimer.current = window.setTimeout(() => void liveCompile.current(), LIVE_DELAY);
  }, [dropAdvice, keepSoon, refreshDirty, refreshOutline]);

  const trackCursor = useCallback((state: EditorState | null) => {
    cursorPlace.set(state && placeOf(state));
    const next = state ? headingsAt(structureOf(state.doc).headings, state.doc.lineAt(state.selection.main.head).number) : [];
    setCrumbs((prev) =>
      prev.length === next.length && next.every((h, i) => h.line === prev[i].line && h.title === prev[i].title) ? prev : next,
    );
  }, []);

  const jumps = useRef(new Jumps());
  const here = useCallback((): Place | null => {
    const path = activeRef.current;
    return path && view.current ? { path, at: view.current.state.selection.main.head } : null;
  }, []);
  /** Before the cursor goes somewhere far. */
  const leave = useCallback(() => {
    const place = here();
    if (place) jumps.current.leave(place);
  }, [here]);

  /** Open files as they are in the last commit. */
  const committed = useRef(new Map<string, string | null>());
  const showChanges = useRef<(change: Shown) => Promise<void>>(async () => {});
  const followed = useCallback((to: { file: string | null; line: number | null } | null) => (to ? void goTo.current(to) : advise("There is nothing to go to from here.")), []);
  const goTo = useRef<(to: { file: string | null; line: number | null }) => Promise<void>>(async () => {});
  const offerPasted = useRef<(pasted: Pasted) => void>(() => {});
  const makeState = useCallback(
    (path: string, text: string, from?: EditorState) => {
      const state = createEditorState(
        path,
        text,
        [
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onEdit();
            if (u.docChanged || u.selectionSet) trackCursor(u.state);
          }),
          links(
            () => activeRef.current,
            followed,
          ),
          IS_LATEX.test(path) ? takesPictures((files) => void addPictures.current(files)) : [],
          IS_LATEX.test(path) ? noticesPasted((p) => offerPasted.current(p)) : [],
          IS_LATEX.test(path) ? references : [],
          IS_LATEX.test(path) ? spelling((word) => askSpelling.current(word)) : [],
          changeMarks(() => activeRef.current && void showChanges.current({ path: activeRef.current })),
        ],
        from,
      );
      const marked = state.update(markProblems(state, path, problems.current)).state;
      return marked.update({ effects: compareWith(committed.current.get(path) ?? null) }).state;
    },
    [onEdit, trackCursor],
  );

  const setProblems = useCallback((next: readonly Diagnostic[]) => {
    problems.current = next;
    for (const [path, buf] of buffers.current) {
      const v = path === activeRef.current ? view.current : null;
      if (v) v.dispatch(markProblems(v.state, path, next));
      else buf.state = buf.state.update(markProblems(buf.state, path, next)).state;
    }
  }, []);

  const inAllEditors = useCallback((effects: StateEffect<unknown>) => {
    for (const [path, buf] of buffers.current) {
      if (path === activeRef.current && view.current) view.current.dispatch({ effects });
      else buf.state = buf.state.update({ effects }).state;
    }
  }, []);
  useLayoutEffect(() => inAllEditors(setVim(vim)), [inAllEditors, vim]);
  useLayoutEffect(() => inAllEditors(setOptions(options)), [inAllEditors, options]);

  // `show` can't give the editor the focus while it is still hidden, as after opening a project.
  const visible = active !== null && !diff && !picture;
  useLayoutEffect(() => {
    if (visible) view.current?.focus();
  }, [visible]);

  useEffect(() => document.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" }), [active, diff, picture, tabs]);

  const show = useCallback((path: string | null) => {
    const v = view.current;
    if (!v) return;
    setDiff(null);
    setPicture(null);
    const prev = activeRef.current && buffers.current.get(activeRef.current);
    if (prev) prev.state = v.state;
    if (path !== activeRef.current) {
      setOutline(null);
      void autosave.current();
    }
    activeRef.current = path;
    setActive(path);
    refreshOutline();
    const next = path && buffers.current.get(path);
    if (next) {
      v.setState(next.state);
      v.focus();
    }
    trackCursor(next ? next.state : null);
  }, [refreshOutline, trackCursor]);

  const loadFile = useCallback(
    async (path: string) => {
      setMessage(null);
      try {
        if (/\.pdf$/i.test(path)) {
          setPdf({ path, data: await api.readBinary(path) });
          setPdfShown(true);
          return;
        }
        if (IS_PICTURE.test(path)) {
          setDiff(null);
          setPicture(path);
          return;
        }
        if (!buffers.current.has(path)) {
          const text = await api.readText(path);
          if (!buffers.current.has(path)) {
            buffers.current.set(path, makeBuffer(makeState(path, text), text));
            setTabs((t) => [...t, path]);
          }
        }
        show(path);
        refreshDirty();
      } catch (e) {
        fail(e);
      }
    },
    [fail, makeState, refreshDirty, setPdfShown, show],
  );

  /** The same, for when the user goes there; they can go back. */
  const openFile = useCallback(
    async (path: string) => {
      if (path !== activeRef.current) leave();
      await loadFile(path);
    },
    [leave, loadFile],
  );

  const travel = useCallback(
    async (way: "back" | "forward") => {
      const place = jumps.current[way](here());
      if (!place) return;
      await loadFile(place.path);
      const v = view.current;
      if (!v || activeRef.current !== place.path) return;
      const at = Math.min(place.at, v.state.doc.length);
      v.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
    },
    [here, loadFile],
  );

  /** Fails with the reason if it can't be done safely. Resolves once the text has changed, in one step to undo. */
  const format = useCallback(
    async (path: string) => {
      const before = stateOf(path);
      if (!before || !IS_LATEX.test(path)) return;
      const { indent } = optionsRef.current;
      const edits = await api.formatText(before.doc.sliceString(0, undefined, "\n"), indent === "tab" ? null : Number(indent));
      const state = stateOf(path);
      const buf = buffers.current.get(path);
      // Typed on meanwhile: the places are no longer right.
      if (!buf || !state || state.doc !== before.doc || edits.length === 0) return;
      const change = {
        changes: edits.map(({ from, to, insert }) => ({ from, to, insert: Text.of(insert.split("\n")) })),
        annotations: isolateHistory.of("full"),
        userEvent: "format",
      };
      if (path === activeRef.current && view.current) view.current.dispatch(change);
      else buf.state = state.update(change).state;
    },
    [stateOf],
  );
  const formatShown = useCallback(() => {
    const path = activeRef.current;
    if (!path || covered.current) return;
    setMessage(null);
    if (!IS_LATEX.test(path)) return advise("Only .tex files can be formatted.");
    format(path).catch(fail);
  }, [fail, format]);

  /** With `quiet`, a file that also changed on disk is left alone and reported in the status bar. */
  const touched = useCallback(() => {
    version.current++;
    setUnbuilt(true);
  }, []);

  const save = useCallback(
    (path: string, quiet = false): Promise<boolean> =>
      queued(async () => {
        const buf = buffers.current.get(path);
        let state = stateOf(path);
        if (!buf || !state) return true;
        // Not while the user may be in the middle of a line.
        if (!quiet && isChanged(state, buf)) {
          if (optionsRef.current.format) {
            await format(path).catch((e) => console.info(String(e)));
            state = stateOf(path);
            if (!state) return true;
          }
          const changes = tidy(state.doc, optionsRef.current);
          if (changes.length > 0) {
            if (path === activeRef.current && view.current) view.current.dispatch({ changes });
            else buf.state = state.update({ changes }).state;
            state = stateOf(path)!;
          }
        }
        const text = docText(state);
        const resolved = () => setConflict((c) => (c === path ? null : c));
        if (text === buf.saved) {
          resolved();
          return true;
        }
        try {
          let ok = await api.writeText(path, text, buf.saved);
          if (!ok) {
            if (quiet) {
              setConflict(path);
              return false;
            }
            const overwrite = await ask(
              `${path} was changed outside Meranti since you opened it. Replace it with your version?`,
              { title: "File changed on disk", kind: "warning", okLabel: "Replace", cancelLabel: "Cancel" },
            );
            if (!overwrite) return false;
            ok = await api.writeText(path, text, null);
          }
          if (ok) {
            setSaved(buf, text, state);
            resolved();
            touched();
          }
          refreshDirty();
          return ok;
        } catch (e) {
          fail(e);
          return false;
        }
      }),
    [fail, format, queued, refreshDirty, stateOf],
  );

  const saveAll = useCallback(
    async (quiet = false) => {
      clearTimeout(liveTimer.current);
      clearTimeout(saveTimer.current);
      let all = true;
      for (const path of [...buffers.current.keys()]) {
        if (await save(path, quiet)) continue;
        // Without questions, one file is no reason to leave the others.
        if (!quiet) return false;
        all = false;
      }
      return all;
    },
    [save],
  );
  autosave.current = async () => {
    if (!liveRef.current && options.autosave !== "off") await saveAll(true);
  };
  useEffect(() => {
    const onBlur = () => void autosave.current();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, []);
  // Whatever is unsaved when it is switched on.
  useEffect(() => void (options.autosave === "pause" && autosave.current()), [options.autosave]);

  /** Changes several files: in the editor if they are open, else on disk. All can be taken back together, or by `takeBack`. */
  const changeFiles = useCallback(
    async (changes: FileChange[], what: string, takeBack?: () => Promise<void>) => {
      const undo: (() => Promise<boolean>)[] = [];
      const left: string[] = [];
      const edit = (path: string, changes: ChangeSet, doc: Text) => {
        const state = stateOf(path);
        const buf = buffers.current.get(path);
        if (!state || !buf || !state.doc.eq(doc)) return false;
        const change = { changes, annotations: isolateHistory.of("full"), userEvent: "input.replace" };
        if (path === activeRef.current && view.current) view.current.dispatch(change);
        else buf.state = state.update(change).state;
        return true;
      };
      await queued(async () => {
        for (const c of changes) {
          const state = stateOf(c.path);
          if (state) {
            const set = ChangeSet.of(c.edits.map(({ from, to, insert }) => ({ from, to, insert: Text.of(insert.split("\n")) })), state.doc.length);
            const back = set.invert(state.doc);
            const after = set.apply(state.doc);
            if (docText(state) === c.old && edit(c.path, set, state.doc)) undo.push(async () => edit(c.path, back, after));
            else left.push(c.path);
          } else if (await api.writeText(c.path, c.new, c.old).catch(() => false)) {
            touched();
            undo.push(() => api.writeText(c.path, c.old, c.new));
          } else left.push(c.path);
        }
      });
      refreshDirty();
      if (left.length > 0) setMessage(`These files changed meanwhile or can't be written, and were left alone: ${left.join(", ")}`);
      if (undo.length === 0) return;
      setDone({
        text: what,
        undo: takeBack ?? (async () => {
          setDone(null);
          let all = true;
          await queued(async () => {
            for (const back of undo) all = (await back().catch(() => false)) && all;
          });
          refreshDirty();
          if (!all) setMessage("Not everything could be undone: some of the files have changed since.");
        }),
      });
    },
    [queued, refreshDirty, stateOf],
  );

  /** There is room for one panel below the text. */
  const toggleProblems = useCallback((on: boolean) => {
    setShowProblems(on);
    if (on) setShowScript(false);
  }, []);
  const toggleScript = useCallback((on: boolean) => {
    setShowScript(on);
    if (on) setShowProblems(false);
  }, []);

  const buildId = useRef(0);
  /** The document being built. */
  const building = useRef<string | null>(null);
  const buildStarted = useRef(0);
  /** `quiet` is for builds the user didn't ask for. Resolves to null if it was overtaken by another, or failed to run. */
  const compile = useCallback(async (quiet = false): Promise<CompileResult | null> => {
    const id = ++buildId.current;
    const at = version.current;
    buildStarted.current = Date.now();
    setCompiling(true);
    setDownloads(0);
    try {
      // What was just saved may have become a document, or stopped being one.
      const documents = await api.documents();
      if (id !== buildId.current) return null;
      keepDocuments(documents);
      const main = chooseMain(documents, settingsRef.current?.main ?? null, activeRef.current, mainRef.current);
      const key = main ?? "";
      building.current = main;
      setUnbuilt(false);
      const last = builds.current.get(key);
      const quick = quiet && !!last?.slow;
      const r = await api.compile(main, quick);
      if (r.cancelled && id === buildId.current) setUnbuilt(true);
      if (id !== buildId.current || r.cancelled) return null;
      // On failure keep the last good PDF.
      const built: Build = { result: r, full: !quick, version: at, slow: quick || r.millis > SLOW_BUILD, pdf: r.pdf ?? last?.pdf ?? null };
      builds.current.set(key, built);
      // The user may be at another document by now.
      if (main !== mainRef.current) return r;
      setResult(r);
      setProblems(r.diagnostics);
      // Half-typed commands are often errors; don't open a panel over them.
      if (!quiet && (r.hint || r.diagnostics.some((d) => d.severity === "error"))) toggleProblems(true);
      if (r.pdf) {
        const data = await api.readBinary(r.pdf);
        if (id === buildId.current && main === mainRef.current) setPdf({ path: r.pdf, data });
      }
      return r;
    } catch (e) {
      if (id === buildId.current) fail(e);
      return null;
    } finally {
      if (id === buildId.current) {
        building.current = null;
        setCompiling(false);
      }
    }
  }, [fail, keepDocuments, setProblems, toggleProblems]);

  // Another document has its own PDF and problems. It isn't compiled before the user wants that.
  useEffect(() => {
    if (!project || !main) return;
    const last = builds.current.get(main);
    setResult(last?.result ?? null);
    setProblems(last?.result.diagnostics ?? []);
    setSpot(null);
    setUnbuilt(building.current !== main && last?.version !== version.current);
    const still = () => mainRef.current === main && builds.current.get(main) === last;
    void (async () => {
      const path = last?.pdf ?? (await api.builtPdf(main));
      const data = path ? await api.readBinary(path) : null;
      if (still()) setPdf(path && data ? { path, data } : null);
    })().catch(() => still() && setPdf(null));
  }, [project?.root, main, setProblems]);

  const toldOfMain = useRef(new Set<string>());
  useEffect(() => {
    const key = `${project?.root}\n${active}`;
    if (!settings?.main || !passedOver(documents, settings.main, active) || toldOfMain.current.has(key)) return;
    toldOfMain.current.add(key);
    setDone({
      text: `This project always compiles ${settings.main}, not the document you just opened.`,
      act: { label: "Compile the open one", run: async () => (setDone(null), changeSettings({ ...settings, main: null })) },
    });
  }, [active, documents, project?.root, settings]);

  const saveAllAndCompile = useCallback(async () => {
    if (await saveAll()) await compile();
  }, [compile, saveAll]);

  /** What to do with the PDF outside the app. */
  const takePdf = useRef<(how: "save" | "open") => Promise<void>>(async () => {});
  takePdf.current = async (how) => {
    const root = project?.root;
    if (!root || !main) return;
    // Never one that is behind the text.
    const last = builds.current.get(main);
    const ready = dirty.size === 0 && !compiling && last?.full && last.version === version.current ? last.result : null;
    if (!ready && !(await saveAll())) return;
    const r = ready ?? (await compile());
    if (!r || projectRef.current?.root !== root) return;
    if (!r.pdf) return advise(r.empty ? `There is no PDF to ${how} yet, as the document has no text.` : `There is no PDF to ${how}, as compiling failed. The problems below say why.`);
    if (how === "open") return api.openPdf(r.pdf).catch(fail);
    const doubt = doubts(r);
    if (doubt && !(await ask(`${doubt} Save it anyway?`, { title: "Save the PDF", kind: "warning", okLabel: "Save anyway", cancelLabel: "Cancel" }))) return toggleProblems(true);
    try {
      const place = await api.savePdf(r.pdf, pdfName(mainRef.current ?? main, project.name));
      if (place) setDone({ text: `Saved the PDF as ${place}` });
    } catch (e) {
      fail(e);
    }
  };
  const savePdf = useCallback(() => void takePdf.current("save"), []);
  const visit = useCallback((url: string) => void api.openAddress(url).catch(fail), [fail]);
  const openPdf = useCallback(() => void takePdf.current("open"), []);

  const scriptRef = useRef(script);
  scriptRef.current = script;
  const startingScript = useRef(false);
  /** The script in front of the user, or else the last one again. */
  const runScript = useCallback(
    async (again = false) => {
      const root = projectRef.current?.root;
      const last = scriptRef.current;
      const shown = !again && !covered.current && activeRef.current && languageOf(activeRef.current) ? activeRef.current : null;
      const path = shown ?? last?.path;
      if (!root || startingScript.current) return;
      if (last && !last.result && !last.error) return toggleScript(true);
      if (!path) return advise(`Open a script first, such as a .py file. Meranti can run ${Object.values(LANGUAGES).map((l) => l.name).join(", ")}.`);
      const program = programOf(languageOf(path)!, programs);
      startingScript.current = true;
      try {
        if (!(await api.scriptsAllowed())) {
          const yes = await ask(`Run the scripts of ${projectRef.current!.name}? A script can do anything you can do on this computer, such as changing or deleting files. Only allow this if you trust everything in this project. You can take it back in Settings > Scripts.`, { title: "Allow scripts", kind: "warning", okLabel: "Allow and run", cancelLabel: "Cancel" });
          if (!yes || projectRef.current?.root !== root) return;
          await api.allowScripts(true);
        }
        if (!(await saveAll()) || projectRef.current?.root !== root) return;
        setScript({ path, program, output: "", result: null });
        toggleScript(true);
      } catch (e) {
        return fail(e);
      } finally {
        startingScript.current = false;
      }
      let changed = false;
      try {
        const result = await api.runScript(path, program);
        if (projectRef.current?.root !== root) return;
        setScript((s) => s && { ...s, result });
        changed = result.code === 0 && result.changed.length > 0;
      } catch (e) {
        if (projectRef.current?.root === root) setScript((s) => s && { ...s, error: String(e) });
      }
      // Quietly, as the user asked for the script. What they typed meanwhile stays unsaved.
      if (changed && mainRef.current) await compile(true);
    },
    [compile, fail, programs, saveAll, toggleScript],
  );
  useEffect(() => {
    // The last of it can come after the result.
    const un = api.onScriptOutput((text) => setScript((s) => s && { ...s, output: addOutput(s.output, text) }));
    return () => void un.then((f) => f());
  }, []);

  liveCompile.current = async () => {
    if (await saveAll(true)) await compile(true);
  };

  const toggleLive = useCallback(() => {
    const next = !liveRef.current;
    setLive(next);
    setConflict(null);
    clearTimeout(liveTimer.current);
    if (next) void liveCompile.current();
  }, [setLive]);

  const changeSettings = useCallback(
    async (next: Settings) => {
      try {
        await api.setSettings(next);
        keepSettings(next);
        if (next.engine !== settings?.engine) builds.current.clear();
        // The language is no concern of the PDF.
        if (next.engine !== settings?.engine || next.main !== settings?.main) await saveAllAndCompile();
      } catch (e) {
        fail(e);
      }
    },
    [fail, keepSettings, saveAllAndCompile, settings],
  );

  const preambles = usePreambles();
  const snippets = useSnippets(settings, (next) => void changeSettings(next));

  /** Git compares files on disk, so unsaved edits go there first. */
  const openDiff = useCallback(
    async (change: Shown) => {
      if (await saveAll()) setDiff(change);
    },
    [saveAll],
  );

  showChanges.current = openDiff;

  const jumpTo = useCallback(
    async (d: { file: string | null; line: number | null; column?: number; length?: number }) => {
      if (!d.file) return;
      leave();
      await loadFile(d.file);
      const v = view.current;
      if (!v || !d.line || activeRef.current !== d.file) return;
      const line = v.state.doc.line(Math.min(d.line, v.state.doc.lines));
      const from = Math.min(line.from + (d.column ?? 0), line.to);
      v.dispatch({
        // The cursor goes to the start, where the eye is.
        selection: { anchor: Math.min(from + (d.length ?? 0), line.to), head: from },
        effects: EditorView.scrollIntoView(from, { y: "center" }),
      });
      v.focus();
    },
    [leave, loadFile],
  );
  goTo.current = jumpTo;

  const showInPdf = useCallback(async () => {
    const [v, file, pdf] = [view.current, activeRef.current, pdfPath.current];
    if (!v || !file || !pdf) return;
    try {
      const line = v.state.doc.lineAt(v.state.selection.main.head).number;
      const found = await api.sourceToPdf(pdf, file, line);
      if (!found) return advise(`Nothing in this PDF comes from ${file}.`);
      setPdfShown(true);
      setSpot(found);
    } catch (e) {
      fail(e);
    }
  }, [fail, setPdfShown]);

  const showSource = useCallback(
    async (page: number, x: number, y: number) => {
      const pdf = pdfPath.current;
      if (!pdf) return;
      try {
        const found = await api.pdfToSource(pdf, page, x, y);
        if (found) await jumpTo(found);
      } catch (e) {
        fail(e);
      }
    },
    [fail, jumpTo],
  );

  const closeTab = useCallback(
    async (path: string) => {
      // It would have been saved in a moment; don't ask about it.
      if (savesItself() && isDirty(path) && (await saveAll(true)) && liveRef.current) void compile(true);
      if (isDirty(path)) {
        const discard = await ask(`Close ${path} without saving? Your changes will be lost.`, {
          title: "Unsaved changes",
          kind: "warning",
          okLabel: "Discard changes",
          cancelLabel: "Keep editing",
        });
        if (!discard) return;
      }
      const order = [...buffers.current.keys()];
      const at = order.indexOf(path);
      closed.current = [...closed.current.filter((c) => c.path !== path), { path, at: stateOf(path)?.selection.main.head ?? 0 }];
      if (activeRef.current === path) show(order[at + 1] ?? order[at - 1] ?? null);
      buffers.current.delete(path);
      void api.releaseText(path).catch(console.error);
      setConflict((c) => (c === path ? null : c));
      setTabs((t) => t.filter((p) => p !== path));
      refreshDirty();
    },
    [compile, isDirty, refreshDirty, saveAll, show, stateOf],
  );

  const reopenTab = useCallback(async () => {
    const there = pathsIn(await api.listFiles());
    for (let last; (last = closed.current.pop()); ) {
      const { path, at } = last;
      if (buffers.current.has(path) || !there.has(path)) continue;
      await openFile(path);
      const v = view.current;
      if (!v || activeRef.current !== path) return;
      const anchor = Math.min(at, v.state.doc.length);
      return v.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
    }
  }, [openFile]);

  const createEntry = useCallback(
    async (path: string, folder: boolean) => {
      await api.createEntry(path, folder);
      setTree(await api.listFiles());
      if (!folder) await openFile(path);
    },
    [openFile],
  );

  /** Rejects with the reason if it isn't possible. */
  const duplicateEntry = useCallback(
    async (entry: Entry, to: string) => {
      const from = entry.path;
      const unsaved = [...buffers.current.keys()].filter((p) => isWithin(p, from) && isDirty(p));
      await api.duplicateEntry(from, to, Object.fromEntries(unsaved.map((p) => [p, docText(stateOf(p)!)])));
      setTree(await api.listFiles());
      keepDocuments(await api.documents());
      if (!entry.children && OPENABLE.test(to)) await openFile(to);
    },
    [isDirty, keepDocuments, openFile, stateOf],
  );

  /** After files moved: the settings may name one of them. `to` is null if they are gone. */
  const followMain = useCallback(async (from: string, to: string | null) => {
    try {
      const now = await api.getSettings();
      if (now.main && isWithin(now.main, from)) {
        now.main = to && movedPath(now.main, from, to);
        await api.setSettings(now);
      }
      keepSettings(now);
      keepDocuments(await api.documents());
    } catch (e) {
      fail(e);
    }
    setTree(await api.listFiles());
  }, [fail, keepDocuments, keepSettings]);

  const renameEntry = useCallback(
    async (from: string, to: string, telling: "changes" | "always" | "never" = "changes") => {
      const inside = () => [...buffers.current.keys()].filter((p) => isWithin(p, from));
      for (const path of inside()) if (!(await save(path))) throw `${path} wasn't saved, so nothing was renamed.`;
      if (diffRef.current && isWithin(diffRef.current.path, from)) setDiff(null);
      if (pictureRef.current && isWithin(pictureRef.current, from)) setPicture(null);
      const there = pathsIn(await api.listFiles());
      const texts = new Map<string, string>();
      for (const path of there) {
        const state = stateOf(path);
        const text = !canName(path) ? null : state ? docText(state) : await api.readText(path).catch(() => null);
        if (text !== null) texts.set(path, text);
      }
      const changes = changesFor({ from, to }, texts, documentsRef.current, there);
      // Queued, so no save can bring back a file under its old name.
      await queued(async () => {
        await api.renameEntry(from, to);
        const moved = (path: string) => movedPath(path, from, to) ?? path;
        const v = view.current;
        for (const path of inside()) void api.releaseText(path).catch(console.error);
        closed.current = closed.current.map((c) => ({ ...c, path: moved(c.path) }));
        const follow = (d: Diagnostic) => (d.file ? { ...d, file: moved(d.file) } : d);
        problems.current = problems.current.map(follow);
        const followed = (r: CompileResult) => ({ ...r, diagnostics: r.diagnostics.map(follow) });
        setResult((r) => r && followed(r));
        builds.current = new Map([...builds.current].map(([path, b]) => [moved(path), { ...b, result: followed(b.result) }]));
        // Ahead of the new list, so that the same document stays.
        keepDocuments(documentsRef.current.map((d) => ({ path: moved(d.path), parts: d.parts.map(moved) })));
        mainRef.current = mainRef.current && moved(mainRef.current);
        buffers.current = new Map(
          [...buffers.current].map(([path, buf]) => {
            const state = stateOf(path) ?? buf.state;
            const next = moved(path);
            return [next, next === path ? buf : makeBuffer(makeState(next, docText(state), state), buf.saved)];
          }),
        );
        const shown = activeRef.current;
        if (v && shown && moved(shown) !== shown) {
          const scroll = v.scrollSnapshot();
          activeRef.current = moved(shown);
          v.setState(buffers.current.get(activeRef.current)!.state);
          v.dispatch({ effects: scroll });
          setActive(activeRef.current);
        }
        jumps.current.follow(moved);
        setTabs((t) => t.map(moved));
        setConflict((c) => c && moved(c));
        setPdf((p) => p && { ...p, path: moved(p.path) });
      });
      const back = async () => {
        setDone(null);
        await renameEntry(to, from, "never").catch(fail);
      };
      const what = folderOf(from) === folderOf(to) ? `Renamed ${from.split("/").pop()} to ${to.split("/").pop()}` : `Moved ${from} to ${folderOf(to) || "the project's folder"}`;
      // Files that were saved stay so, as what they name is on the disk.
      const saved = changes.map((c) => c.path).filter((p) => buffers.current.has(p) && !isDirty(p));
      await changeFiles(changes, `${what}, and updated ${changes.map((c) => c.path).join(", ")}.`, back);
      for (const path of saved) await save(path);
      if (telling === "never") setDone(null);
      else if (telling === "always" && changes.length === 0) setDone({ text: `${what}.`, undo: back });
      await followMain(from, to);
      refreshDirty();
      refreshOutline();
    },
    [changeFiles, fail, isDirty, followMain, keepDocuments, makeState, queued, refreshDirty, refreshOutline, save, stateOf],
  );

  const moveEntry = (path: string, folder: string) => void renameEntry(path, joinPath(folder, path.split("/").pop()!), "always").catch(fail);

  const trashEntry = useCallback(
    async (entry: Entry) => {
      const { path } = entry;
      const yes = await ask(`Move ${path}${entry.children ? " and everything in it" : ""} to the trash?`, {
        title: "Move to trash",
        kind: "warning",
        okLabel: "Move to trash",
        cancelLabel: "Cancel",
      });
      if (!yes) return;
      const inside = () => [...buffers.current.keys()].filter((p) => isWithin(p, path));
      // So that the trash has the latest text.
      for (const p of inside()) if (!(await save(p))) return;
      try {
        await queued(() => api.trashEntry(path));
      } catch (e) {
        return fail(e);
      }
      if (diffRef.current && isWithin(diffRef.current.path, path)) setDiff(null);
      if (pictureRef.current && isWithin(pictureRef.current, path)) setPicture(null);
      jumps.current.follow((p) => (isWithin(p, path) ? null : p));
      for (const p of inside()) await closeTab(p);
      setPdf((p) => (p && isWithin(p.path, path) ? null : p));
      await followMain(path, null);
    },
    [closeTab, fail, followMain, queued, save],
  );

  /** Set by the merge view: keeps what is half resolved, also when the app closes. */
  const keepMerge = useRef<() => Promise<void>>(async () => {});
  const rememberSession = useCallback(() => {
    const root = projectRef.current?.root;
    if (!root) return;
    const open = [...buffers.current.keys()].map((path) => ({ path, at: stateOf(path)!.selection.main.head }));
    keepSession(root, { tabs: open, active: activeRef.current, main: mainRef.current });
  }, [stateOf]);

  const confirmDiscardAll = useCallback(async () => {
    rememberSession();
    await keepMerge.current();
    if (savesItself()) await saveAll(true);
    const unsaved = [...buffers.current.keys()].filter(isDirty);
    if (unsaved.length === 0) return true;
    return ask(`These files have unsaved changes:\n${unsaved.join("\n")}`, {
      title: "Unsaved changes",
      kind: "warning",
      okLabel: "Discard changes",
      cancelLabel: "Keep editing",
    });
  }, [isDirty, rememberSession, saveAll]);

  const openProject = useCallback(
    async (path: string, file: string | null = null) => {
      try {
        if (!(await confirmDiscardAll())) return;
        // Queued, so no save from the old project can land in the new one.
        await api.stopScript();
        const info = await queued(async () => {
          const opened = await api.openProject(path);
          show(null);
          buffers.current.clear();
          committed.current.clear();
          jumps.current.clear();
          closed.current = [];
          problems.current = [];
          return opened;
        });
        await keepNothing();
        // Before anything is shown, as that is remembered in its place.
        const last = openedProject(info.root, info.name);
        setTabs([]);
        setDirty(new Set());
        setPdf(null);
        builds.current.clear();
        mainRef.current = last.main ?? null;
        setSpot(null);
        setSearchFor(null);
        setDone(null);
        setMessage(null);
        setConflict(null);
        clearTimeout(liveTimer.current);
        clearTimeout(saveTimer.current);
        setUnbuilt(false);
        setProject(info);
        keepDocuments(info.documents);
        setTree(info.tree);
        buildId.current++;
        setCompiling(false);
        setResult(null);
        setShowProblems(false);
        setScript(null);
        setShowScript(false);
        const loaded = await api.getSettings().catch((e) => (fail(e), null));
        keepSettings(loaded);
        const main = chooseMain(info.documents, loaded?.main ?? null, null, last.main ?? null);
        const there = pathsIn(info.tree);
        for (const { path, at } of last.tabs) {
          if (!there.has(path)) continue;
          // One that can't be read any more is no reason to complain.
          const text = await api.readText(path).catch(() => null);
          if (text === null) continue;
          const state = makeState(path, text);
          const anchor = Math.min(at, state.doc.length);
          buffers.current.set(path, makeBuffer(state.update({ selection: { anchor } }).state, text));
        }
        const lost = await api.lostText().catch((e) => (console.error(e), {}));
        const back: string[] = [];
        for (const [path, { text, saved }] of Object.entries(lost)) {
          // It may have been saved just before.
          if (text === saved || (await api.readText(path).catch(() => null)) === text) continue;
          // As a change to what was there, so it can be undone, and saving asks if the file is different now.
          const buffer = makeBuffer(makeState(path, saved), saved);
          buffer.state = replaceText(buffer.state, text);
          buffers.current.set(path, buffer);
          back.push(path);
        }
        keepFor.current = info.root;
        keepSoon();
        refreshDirty();
        if (back.length > 0) setDone({ text: `Meranti didn't close properly the last time. Your unsaved text is back in ${back.join(", ")}, but not saved yet.` });
        setTabs([...buffers.current.keys()]);
        const shown = last.active && buffers.current.has(last.active) ? last.active : [...buffers.current.keys()][0];
        const first = back[0] ?? file ?? shown ?? main;
        if (first) {
          await loadFile(first);
          const v = view.current;
          if (v) v.dispatch({ effects: EditorView.scrollIntoView(v.state.selection.main.head, { y: "center" }) });
        }
        if (main && loaded) void compile();
      } catch (e) {
        fail(e);
      }
    },
    [compile, confirmDiscardAll, fail, keepDocuments, keepSettings, loadFile, makeState, queued, show],
  );

  // The window may also be closed by a crash or a shutdown.
  useEffect(() => {
    if (!project) return;
    const timer = setInterval(rememberSession, 15_000);
    rememberSession();
    return () => clearInterval(timer);
  }, [active, project, rememberSession, tabs]);

  /** A folder, or a file with the project it is in. */
  const openPath = useCallback(async (path: string) => {
    try {
      let { root, file, crowded } = await api.locateProject(path);
      const here = projectRef.current?.root;
      if (here && file && isWithin(`${root}/${file}`, here)) return await openFile(`${root}/${file}`.slice(here.length + 1));
      if (file && crowded) {
        const name = file.split("/").pop()!;
        const yes = await ask(`Meranti opens a file together with its folder, and ${root} holds too much else for that. Copy ${name} to a new folder beside it, and open that? Files it uses, such as pictures, aren't copied.`, { title: "Open a file", kind: "info", okLabel: "Copy and open", cancelLabel: "Cancel" });
        if (!yes) return;
        ({ root, file } = await api.locateProject(await api.giveOwnFolder(path)));
      }
      await openProject(root, file);
    } catch (e) {
      fail(e);
    }
  }, [fail, openFile, openProject]);
  const openPathRef = useRef(openPath);
  openPathRef.current = openPath;

  const pickFile = useCallback(async () => {
    const path = await pick({ title: "Open a file", filters: [{ name: "LaTeX", extensions: ["tex", "ltx", "bib", "sty", "cls"] }, { name: "All files", extensions: ["*"] }] });
    if (path) await openPath(path);
  }, [openPath]);

  const pickProject = useCallback(async () => {
    const path = await pick({ directory: true, title: "Open a LaTeX project" });
    if (path) await openProject(path);
  }, [openProject]);

  /** Past the preamble, where the writing starts. */
  const toBody = useCallback(() => {
    const v = view.current;
    if (!v || !activeRef.current) return;
    const { doc } = v.state;
    const start = /\\begin\{document\}[^\n]*\n(?:\s*\\(?:maketitle|tableofcontents|thispagestyle\{\w+\})[^\n]*\n)*\n?/.exec(doc.sliceString(0, undefined, "\n"));
    if (!start) return;
    const anchor = start.index + start[0].length;
    v.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
  }, []);

  /** Pick up outside edits, but never over the user's unsaved work. */
  const syncFromDisk = useCallback(async () => {
    try {
      setTree(await api.listFiles());
      keepDocuments(await api.documents());
      for (const [path, buf] of [...buffers.current]) {
        await queued(async () => {
          const disk = await api.readText(path).catch(() => null);
          const state = stateOf(path);
          // The tab may have closed, or another project opened, meanwhile.
          if (buffers.current.get(path) !== buf) return;
          if (disk === null || !state || disk === buf.saved) return;
          if (isChanged(state, buf)) return; // Save will ask what to do.
          const next = makeState(path, disk);
          const anchor = Math.min(state.selection.main.head, next.doc.length);
          buf.state = next.update({ selection: { anchor } }).state;
          setSaved(buf, disk, buf.state);
          void api.releaseText(path).catch(console.error);
          if (path === activeRef.current) {
            view.current?.setState(buf.state);
            trackCursor(buf.state);
            refreshOutline();
          }
        });
      }
      // Compiled PDFs are loaded when the build finishes, not half-written.
      if (pdfPath.current && !pdfPath.current.startsWith(".meranti/")) {
        const path = pdfPath.current;
        const data = await api.readBinary(path).catch(() => null);
        if (data && pdfPath.current === path) setPdf({ path, data });
      }
      refreshDirty();
    } catch (e) {
      fail(e);
    }
  }, [fail, keepDocuments, makeState, queued, refreshDirty, refreshOutline, stateOf, trackCursor]);

  /** Another branch may lack files that are open, or use other settings. */
  const reload = useCallback(async () => {
    await syncFromDisk();
    try {
      const paths = pathsIn(await api.listFiles());
      for (const path of [...buffers.current.keys()]) if (!paths.has(path) && !isDirty(path)) await closeTab(path);
      keepSettings(await api.getSettings());
    } catch (e) {
      fail(e);
    }
  }, [closeTab, fail, isDirty, keepSettings, syncFromDisk]);

  const openSide = useCallback(
    (tab: SideTab) => {
      setSideTab(tab);
      setSideShown(true);
    },
    [setSideShown, setSideTab],
  );

  const showConflict = useCallback((path: string | null) => {
    openSide("git");
    setDiff(path === null ? null : { path });
  }, [openSide]);

  const git = useGit({ project: project?.root ?? null, saveAll, queued, reload, showConflict });

  // Status is read after anything that may have made a commit or switched branches.
  useEffect(() => {
    if (!active || git.status === undefined) return;
    let current = true;
    api.gitCommitted(active).then((text) => {
      const buf = buffers.current.get(active);
      if (!current || !buf || committed.current.get(active) === text) return;
      committed.current.set(active, text);
      const effects = compareWith(text);
      if (active === activeRef.current) view.current?.dispatch({ effects });
      else buf.state = buf.state.update({ effects }).state;
    }, console.error);
    return () => {
      current = false;
    };
  }, [active, git.status]);

  useEffect(() => {
    const v = new EditorView({ parent: host.current! });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api.startupPath().then((p) => (p ? openPath(p) : undefined), fail);
  }, [fail, openPath]);

  useEffect(() => {
    const un = api.onFilesChanged(() => {
      // Saving just before a build is heard of only now.
      if (Date.now() - buildStarted.current > 1000) version.current++;
      void syncFromDisk();
      void git.refresh();
    });
    return () => void un.then((f) => f());
  }, [git.refresh, syncFromDisk]);

  useEffect(() => {
    const un = getCurrentWindow().onCloseRequested(async (e) => {
      if (!(await confirmDiscardAll())) return e.preventDefault();
      await keepNothing();
    });
    return () => void un.then((f) => f());
  }, [confirmDiscardAll]);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const writeCommit = useCallback(() => {
    openSide("git");
    git.setView("changes");
    setTimeout(() => document.querySelector<HTMLElement>(".commit textarea")?.focus());
  }, [git.setView, openSide]);

  const searchFiles = useCallback(() => {
    const state = view.current?.state;
    const picked = state && activeRef.current ? state.sliceDoc(state.selection.main.from, state.selection.main.to) : "";
    openSide("search");
    setSearchFor({ text: /[\r\n]/.test(picked) ? "" : picked });
  }, [openSide]);
  /** As it is in the editor, if it is open there. */
  const textOf = async (path: string) => {
    const state = stateOf(path);
    return state ? docText(state) : api.readText(path);
  };
  const editedTexts = () =>
    Object.fromEntries([...buffers.current.keys()].filter(isDirty).map((path) => [path, docText(stateOf(path)!)]));

  // Also after other files changed, which is when there is a new tree.
  useEffect(() => {
    setReferences(options.references ? async () => (activeRef.current ? api.checkReferences(activeRef.current, editedTexts()) : []) : null);
  }, [options.references, tree]);

  useEffect(() => {
    setDefinitions(async () => {
      if (!main) return [];
      const there = pathsIn(tree);
      const folder = main.slice(0, main.lastIndexOf("/") + 1);
      const text = await textOf(main);
      // The preamble, and what it loads from the project.
      const packages = [...text.matchAll(/\\(?:usepackage|RequirePackage|documentclass)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g)].flatMap(([, names]) => names.split(",").flatMap((n) => [`${folder}${n.trim()}.sty`, `${folder}${n.trim()}.cls`]));
      const parts = includes(text, main, folder).map((maybe) => maybe.find((p) => there.has(p)));
      const files = [...packages.filter((p) => there.has(p)), ...parts.filter((p) => p !== undefined)];
      return [...(await Promise.all(files.map((p) => textOf(p).catch(() => "")))), text];
    });
  }, [project, settings, tree]);

  useEffect(() => {
    let stale = false;
    void (async () => {
      let preamble = "";
      const read = async (path: string) => {
        const text = await textOf(path);
        preamble += withoutComments(text).split("\\begin{document}")[0];
        return text;
      };
      if (main) await readPreamble(main, pathsIn(tree), read).catch(() => null);
      if (!stale) setDocumentSpeaks(documentLanguage(preamble));
    })();
    return () => void (stale = true);
  }, [main, tree]);

  const addCitation = async (file: string, key: string, entry: string | null, cite: boolean) => {
    const v = view.current;
    if (cite && v) {
      const { from, to } = v.state.selection.main;
      const line = v.state.doc.lineAt(from);
      // Between the braces of a citation, only the key is missing.
      const inside = /\\[A-Za-z]*cite[A-Za-z]*\*?(?:\[[^\]]*\])*\{([^{}]*)$/i.exec(line.text.slice(0, from - line.from));
      const insert = !inside ? `\\cite{${key}}` : /[^,\s]\s*$/.test(inside[1]) ? `, ${key}` : key;
      v.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: "input", scrollIntoView: true });
    }
    if (entry) await addToBibliography(file, entry, key);
  };
  const addToBibliography = async (file: string, entry: string, what: string) => {
    try {
      const isNew = !pathsIn(tree).has(file);
      if (isNew) {
        await api.createEntry(file, false);
        setTree(await api.listFiles());
      }
      const old = await textOf(file);
      const insert = (old.trim() ? (/\n\s*$/.test(old) ? "\n" : "\n\n") : "") + entry + "\n";
      const at = old.replace(/\r\n/g, "\n").length;
      const change = { path: file, old, new: old + (old.includes("\r\n") ? insert.replace(/\n/g, "\r\n") : insert), edits: [{ from: at, to: at, insert }] };
      await changeFiles([change], `Added ${what} to ${file}.${isNew ? ` The document needs to name it, as in \\bibliography{${file.replace(/\.bib$/, "")}}.` : ""}`);
    } catch (e) {
      fail(e);
    }
  };

  /** The parts that a main file loads, as they are in the project. */
  const partsUsed = async (main: string) =>
    Promise.all(usedIn(await textOf(main)).map(async (id) => ({ id, text: await textOf(pathOf(id, main)).catch(() => "") })));
  /** Makes the project load these parts. A file that is there already is used as it is. */
  const addParts = async (main: string, parts: Part[], sure = false) => {
    const files = await api.listFiles();
    const there = pathsIn(files);
    const old = await textOf(main);
    const lf = old.replace(/\r\n/g, "\n");
    const mine = await Promise.all(parts.map(async (p) => {
      const path = pathOf(p.id, main);
      return { ...p, path, isNew: !there.has(path), text: there.has(path) ? await textOf(path) : p.text };
    }));
    const places = placesFor(lf, mine, await partsUsed(main));
    if (!places) throw `${main} has no preamble to add this to: it needs a \\documentclass and a \\begin{document}.`;
    if (!sure) {
      const now = await readPreamble(main, there, textOf);
      const problems = (await Promise.all(mine.map((p) => clashesOf(p, now)))).flat();
      if (problems.length > 0 && !(await ask(`${problems.join(" ")} LaTeX will probably stop at this until you take one of them out. Add ${parts.map((p) => p.name).join(", ")} anyway?`, { title: "Add to the preamble", kind: "warning", okLabel: "Add anyway", cancelLabel: "Cancel" }))) return;
    }
    const edits = places.map(({ at, insert }) => ({ from: at, to: at, insert }));
    const after = ChangeSet.of(edits, lf.length).apply(Text.of(lf.split("\n"))).sliceString(0, undefined, old.includes("\r\n") ? "\r\n" : "\n");
    const fresh = mine.filter((p) => p.isNew);
    for (const p of fresh) await api.createEntry(p.path, false);
    const kept = mine.filter((p) => !p.isNew && !sameText(p.text, parts.find((q) => q.id === p.id)!.text));
    const names = parts.map((p) => p.name).join(", ");
    await changeFiles(
      [...fresh.map((p) => ({ path: p.path, old: "", new: p.text, edits: [{ from: 0, to: 0, insert: p.text }] })), { path: main, old, new: after, edits }],
      `Added ${names} to the preamble of ${main}.${kept.length > 0 ? ` ${kept.map((p) => p.path).join(", ")} was there already and is used as it is.` : ""}`,
      async () => {
        setDone(null);
        for (const p of parts) await removePart(main, p.id);
        setDone({ text: `Took ${names} out of ${main} again.` });
      },
    );
    setTree(await api.listFiles());
  };
  /** Its file goes to the trash, unless it has something that isn't in the settings. */
  const removePart = async (main: string, id: string) => {
    const path = pathOf(id, main);
    const old = await textOf(main);
    const lf = old.replace(/\r\n/g, "\n");
    const edits = withoutPart(lf, id);
    const text = await textOf(path).catch(() => null);
    const known = preambles.all.find((p) => p.id === id);
    const drop = text !== null && known !== undefined && sameText(text, known.text);
    const after = ChangeSet.of(edits, lf.length).apply(Text.of(lf.split("\n"))).sliceString(0, undefined, old.includes("\r\n") ? "\r\n" : "\n");
    const name = known?.name ?? id;
    await changeFiles([{ path: main, old, new: after, edits }], `Took ${name} out of the preamble of ${main}.${text !== null && !drop ? ` ${path} is still there, as it has changes of its own.` : ""}`, async () => {
      setDone(null);
      await addParts(main, [{ id, name, text: text ?? known?.text ?? "" }], true);
    });
    if (drop) {
      if (buffers.current.has(path)) await closeTab(path);
      await queued(() => api.trashEntry(path));
    }
    setTree(await api.listFiles());
  };
  const replacePart = async (main: string, part: Part) => {
    const path = pathOf(part.id, main);
    const old = await textOf(path);
    await changeFiles([{ path, old, new: part.text, edits: [{ from: 0, to: old.replace(/\r\n/g, "\n").length, insert: part.text }] }], `${path} is as in your settings now.`);
  };

  /** `parts` is null for a template to change, rather than a project that is new. */
  const openNew = async (root: string, parts: Part[] | null) => {
    await openProject(root);
    if (projectRef.current?.root !== root || !parts) return;
    try {
      if (parts.length > 0) {
        await addParts(mainRef.current ?? "main.tex", parts, true);
        await saveAll();
      }
    } catch (e) {
      fail(e);
    }
    toBody();
  };

  /** What the user was told about and didn't want, or has to settle: once is enough. */
  const told = useRef(new Set<string>());
  /** One at a time, or the same line could be added twice. */
  const providing = useRef<Promise<void>>(Promise.resolve());
  /** Sees to it that the preamble has what a snippet needs, and says so. */
  const provideFor = async ({ name, text }: Snippet) => {
    const needs = needsOf(text);
    // A file or table that was put into the text comes this way too.
    const forWhat = name === TABLE || pathsIn(tree).has(name) ? name : `the snippet ${name}`;
    const capital = (t: string) => t.replace(/^the /, "The ");
    const root = project?.root;
    const own = activeRef.current;
    if (needs.length === 0 || !root || !own || !IS_LATEX.test(own)) return;
    // Homework is often a folder of documents that have nothing to do with each other.
    const main = /^[ \t]*\\documentclass/m.test(await textOf(own)) ? own : mainRef.current;
    if (!main) return;
    const isNew = (what: string) => !told.current.has(`${root}\n${main}\n${what}`);
    const tell = (what: string) => void told.current.add(`${root}\n${main}\n${what}`);
    const found = missing(needs, await readPreamble(main, pathsIn(tree), textOf));
    const problems = found.problems.filter(isNew);
    const add = found.add.filter((n) => isNew(n.line));
    problems.forEach(tell);
    const lines = add.map((n) => n.line).join(" ");
    const what = add.map((n) => `the ${n.kind} ${n.name}`).join(" and ");
    const change = async (places: (lf: string) => { from: number; to: number; insert: string }[] | null, note: string, takeBack?: () => Promise<void>) => {
      const old = await textOf(main);
      const lf = old.replace(/\r\n/g, "\n");
      const edits = places(lf);
      if (!edits || projectRef.current?.root !== root) return false;
      if (edits.length === 0) return true;
      const after = ChangeSet.of(edits, lf.length).apply(Text.of(lf.split("\n"))).sliceString(0, undefined, old.includes("\r\n") ? "\r\n" : "\n");
      await changeFiles([{ path: main, old, new: after, edits }], note, takeBack);
      return true;
    };
    const takeBack = async () => {
      setDone(null);
      add.forEach((n) => tell(n.line));
      // The user may have typed on, so by what the lines say, not by where they were.
      await change((lf) => add.flatMap(({ line }) => {
        const at = `\n${lf}`.indexOf(`\n${line}\n`);
        return at < 0 ? [] : [{ from: at, to: at + line.length + 1, insert: "" }];
      }).sort((a, b) => a.from - b.from), `Took ${what} out of ${main} again. Meranti won't add this again until you reopen it.`);
    };
    const addAll = async () => {
      setDone(null);
      const partIs = rolesOf(await partsUsed(main));
      const put = await change((lf) => insertions(lf, add, partIs)?.map(({ at, insert }) => ({ from: at, to: at, insert })) ?? null, [`Added ${what} to ${main}, for ${forWhat}.`, ...problems].join(" "), takeBack);
      if (!put && projectRef.current?.root === root) setDone({ text: `${capital(forWhat)} needs this before \\begin{document}, but ${main} has no place for it: ${lines}` });
    };
    if (add.length > 0 && optionsRef.current.needs === "add") return addAll();
    add.forEach((n) => tell(n.line));
    if (add.length > 0) setDone({ text: [`${capital(forWhat)} needs ${what}, which ${main} doesn't have.`, ...problems].join(" "), act: { label: "Add it", run: addAll } });
    else if (problems.length > 0) setDone({ text: `${capital(forWhat)}: ${problems.join(" ")}` });
  };
  const makeTable = (rows: Rows, at: { from: number; to: number }) => {
    const v = view.current;
    if (!v) return;
    insertSnippet({ name: TABLE, text: tableOf(rows, v.state.doc.sliceString(0, at.from, "\n")) }, at)(v);
    v.focus();
  };
  const tableFromSelection = () => {
    const v = view.current;
    if (!v) return;
    const { from, to } = v.state.selection.main;
    const rows = rowsIn(v.state.doc.sliceString(from, to, "\n"), true);
    if (rows) makeTable(rows, { from, to });
    else advise("Select the lines of the table first. Their cells need tabs, commas, semicolons or | between them.");
  };
  /** Puts entries in the bibliography, but not again if they are there, and cites them. */
  const citeEntries = async (entries: Written[], at: { from: number; to: number }) => {
    const files = [...pathsIn(tree)].filter((p) => /\.bib$/i.test(p));
    const taken = new Set<string>();
    const dois = new Map<string, string>();
    for (const f of files) for (const [small, { key, doi }] of keysIn(await textOf(f))) (taken.add(small), doi && dois.set(doi, key));
    const added: string[] = [];
    const keys = entries.map((e) => {
      const doi = doiOf(e.text);
      const there = doi && dois.get(doi);
      if (there) return there;
      const parsed = parseEntry(e.text);
      const key = taken.has(e.key.toLowerCase()) && parsed ? keyFor(parsed, taken) : e.key;
      taken.add(key.toLowerCase());
      added.push(withKey(e, key));
      return key;
    });
    const v = view.current;
    if (!v) return;
    v.dispatch({ selection: { anchor: at.from, head: at.to } });
    const file = files[0] ?? "references.bib";
    await addCitation(file, keys.join(", "), added.length > 0 ? added.join("\n\n") : null, true);
    v.focus();
    if (added.length === 0) setDone({ text: `${keys.join(", ")} ${keys.length > 1 ? "were" : "was"} in the bibliography already.` });
  };
  offerPasted.current = ({ from, to, what }) => {
    const v = view.current;
    const place = activeRef.current;
    if (!v || !place) return;
    const text = v.state.sliceDoc(from, to);
    // The user may have written on meanwhile.
    const act = (run: () => unknown) => async () => {
      setDone(null);
      if (activeRef.current === place && !covered.current && v.state.sliceDoc(from, to) === text) await run();
      else advise("The pasted text has changed since, so it was left alone.");
    };
    if ("rows" in what) setDone({ text: "You pasted a table.", act: { label: "Make it a LaTeX table", run: act(() => makeTable(what.rows, { from, to })) } });
    else
      setDone({
        text: what.entries.length > 1 ? `You pasted ${what.entries.length} BibTeX entries.` : "You pasted a BibTeX entry.",
        act: { label: "Put in the bibliography and cite", run: act(() => citeEntries(what.entries, { from, to }).catch(fail)) },
      });
  };
  whenInserted((which) => {
    providing.current = providing.current.then(() => provideFor(which)).catch(fail);
  });

  /** Of the document, as it is in the editor. */
  const countAll = async () => {
    if (!main) throw new Error("There is no main file yet. Choose it in Settings, under Project.");
    return countDocument(main, pathsIn(tree), textOf);
  };
  const counted = () => {
    const state = view.current?.state;
    if (!active || !IS_LATEX.test(active) || !state || covered.current) return null;
    const { empty, from, to } = state.selection.main;
    return { path: active, words: countWords(docText(state)), selected: empty ? null : countWords(state.sliceDoc(from, to)) };
  };

  const replaceFiles = useCallback(() => {
    openSide("search");
    setSearchFor({ text: "", replace: true });
  }, [openSide]);
  const replaceFound = async (changes: FileChange[]) => {
    const what = extent(changes);
    const yes = await ask(`Replace ${what}? Files that aren't open are changed on disk.`, { title: "Replace in all files", kind: "warning", okLabel: "Replace", cancelLabel: "Cancel" });
    if (yes) await changeFiles(changes, `Replaced ${what}.`);
  };
  const renameKey = useCallback(() => {
    const state = view.current?.state;
    const path = activeRef.current;
    if (!state || !path || covered.current) return;
    const line = state.doc.lineAt(state.selection.main.head);
    const key = keyAt(line.text, state.selection.main.head - line.from, /\.bib$/i.test(path));
    if (key) setRenaming(key);
    else advise("There is no label or citation key at the cursor.");
  }, []);

  const searchPdf = useCallback(() => {
    setPdfShown(true);
    setFindInPdf({});
  }, [setPdfShown]);

  const resizeText = useRef<(step: 1 | -1 | 0) => void>(() => {});
  const commandsRef = useRef<() => Command[]>(() => []);
  const switchTab = useCallback(
    (step: 1 | -1) => {
      const at = activeRef.current ? tabs.indexOf(activeRef.current) : -1;
      if (tabs.length > 0) show(tabs[(at + step + tabs.length) % tabs.length]);
    },
    [show, tabs],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || vimWants(e)) return;
      if (matches(e, "commit") && (e.target as Element).closest?.(".commit")) return; // Before compiling, which has the same keys.
      if (matches(e, "commitBox") && projectRef.current) writeCommit();
      else if (matches(e, "search") && projectRef.current) searchFiles();
      else if (matches(e, "replaceAll") && projectRef.current) replaceFiles();
      else if (matches(e, "renameKey") && (e.target as Element).closest?.(".editor .cm-content")) renameKey();
      else if (matches(e, "goToFile")) setPalette(projectRef.current ? "" : ">");
      else if (matches(e, "commands")) setPalette(">");
      else if (matches(e, "goToHeading")) setPalette("@");
      else if (matches(e, "back") && (e.target as Element).closest?.(".pdf")?.querySelector("[data-trail]")) return; // The PDF goes back.
      else if (matches(e, "back")) void travel("back");
      else if (matches(e, "forward")) void travel("forward");
      else if (matches(e, "nextTab")) switchTab(1);
      else if (matches(e, "previousTab")) switchTab(-1);
      else if (matches(e, "toggleSide")) setSideShown(!sideShown);
      else if (matches(e, "compile")) void saveAllAndCompile();
      else if (matches(e, "savePdf") && projectRef.current) savePdf();
      else if (matches(e, "openPdf") && projectRef.current) openPdf();
      else if (matches(e, "runScript") && projectRef.current) void runScript();
      else if (matches(e, "spelling") && activeRef.current && !covered.current) askSpelling.current(misspelledAt(view.current!, view.current!.state.selection.main.head));
      else if (matches(e, "findInPdf") && pdfPath.current) searchPdf();
      else if (matches(e, "format")) formatShown();
      else if (matches(e, "findCursor")) void showInPdf();
      else if (matches(e, "open")) void pickProject();
      else if (matches(e, "openFile")) void pickFile();
      else if (matches(e, "newProject")) setPanel("new");
      else if (matches(e, "settings")) setPanel("settings");
      else if (matches(e, "shortcuts")) setPanel("shortcuts");
      else if ((["biggerText", "smallerText", "usualText"] as const).some((id) => matches(e, id)) && pdfPath.current && (e.target as Element).closest?.(".pdf")) return; // For the PDF.
      else if (matches(e, "biggerText")) resizeText.current(1);
      else if (matches(e, "smallerText")) resizeText.current(-1);
      else if (matches(e, "usualText")) resizeText.current(0);
      else if (matches(e, "reopenTab") && projectRef.current) void reopenTab().catch(fail);
      else if (matches(e, "closeTab") && covered.current) show(activeRef.current);
      else if (matches(e, "closeTab") && activeRef.current) void closeTab(activeRef.current);
      else {
        // The rest are done as the list of commands does them, if they are on it now.
        const id = PALETTE_ONLY.find((id) => matches(e, id));
        const found = id && commandsRef.current().find((c) => c.id === id);
        if (!found) return;
        found.run();
      }
      e.preventDefault();
      e.stopPropagation();
    };
    // Capture phase: the editor binds Ctrl+Enter to "insert blank line".
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [closeTab, formatShown, openPdf, pickFile, pickProject, renameKey, reopenTab, replaceFiles, runScript, saveAllAndCompile, searchFiles, searchPdf, setSideShown, show, showInPdf, sideShown, switchTab, travel, writeCommit]);

  /** One size up or down, or 0 for the usual size. */
  resizeText.current = (step) => {
    const at = EDITOR_SIZES.indexOf(appearance.editorSize) + step;
    if (step === 0) appearance.setEditorSize(DEFAULT_EDITOR_SIZE);
    else if (EDITOR_SIZES[at]) appearance.setEditorSize(EDITOR_SIZES[at]);
  };
  vimActions.save = async () => {
    const saved = await saveAll();
    if (saved) void compile();
    return saved;
  };
  vimActions.close = () => void (activeRef.current && closeTab(activeRef.current));
  vimActions.open = () => void pickProject();

  const errors = result?.diagnostics.filter((d) => d.severity === "error").length ?? 0;
  const warnings = result?.diagnostics.filter((d) => d.severity === "warning").length ?? 0;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const changed = git.status?.files.length ?? 0;

  const texFiles = useMemo(() => [...pathsIn(tree)].filter((p) => /\.tex$/i.test(p)), [tree]);
  const pdfPlace = pdfShown ? pdfSide : "hidden";
  const placePdf = (place: Side | "hidden") => {
    if (place !== "hidden") setPdfSide(place);
    setPdfShown(place !== "hidden");
  };

  const scriptRuns = !!script && !script.result && !script.error;
  const merging = !!diff && !diff.commit && !!git.status?.files.find((f) => f.path === diff.path)?.conflict;
  /** The PDF doesn't show the text as it is now. */
  const behind = dirty.size > 0 || unbuilt || (!!result && ((!result.pdf && !result.empty) || !result.settled));
  // Three texts side by side need the room.
  const showPdf = pdfShown && !merging && !!project;
  const room = windowWidth - EDGE;
  const showSide = sideShown && !!project;
  const panes = fitPanes(sizes, room, showPdf, showSide);

  const insertFile = async (path: string) => {
    const [place, folder] = [activeRef.current, folderOf(main ?? "")];
    setMessage(null);
    try {
      const text = isTable(path) ? await textOf(path) : "";
      const v = view.current;
      if (!v || !place || activeRef.current !== place) return;
      setPicture(null);
      const before = v.state.doc.sliceString(0, v.state.selection.main.from, "\n");
      if (docText(v.state).includes("\\begin{document}") && !before.includes("\\begin{document}")) return advise("Put the cursor where it should go first, somewhere after \\begin{document}.");
      insertSnippet({ name: path, text: insertionOf(path, folder, text, before) })(v);
      v.focus();
    } catch (e) {
      fail(e instanceof Error ? e.message : e);
    }
  };

  /** What else the menu of a file offers. */
  const fileActions = ({ path }: Entry): { label: string; run: () => void }[] => {
    const found: { label: string; run: () => void }[] = [];
    if (active && IS_LATEX.test(active) && !diff && canInsert(path) && path !== active && !documents.some((d) => d.path === path)) found.push({ label: "Insert into the text", run: () => void insertFile(path) });
    if (settings && settings.main === path) found.push({ label: "Stop always compiling this file", run: () => void changeSettings({ ...settings, main: null }) });
    else if (settings && documents.some((d) => d.path === path)) found.push({ label: "Always compile this file", run: () => void changeSettings({ ...settings, main: path }) });
    return found;
  };

  const commands = (): Command[] => {
    const command = (id: ShortcutId, run: () => void, label: string = SHORTCUTS[id].what, on?: boolean): Command => ({ id, label, on, run });
    const inEditor = (id: keyof typeof EDITOR_COMMANDS) => command(id, () => {
      const v = view.current;
      v?.focus();
      if (v) EDITOR_COMMANDS[id](v);
    });
    const withFile = active !== null && !diff && !picture;
    return [
      ...(project ? [command("compile", () => void saveAllAndCompile()), command("savePdf", savePdf), command("openPdf", openPdf), command("runScript", () => void runScript())] : []),
      ...(scriptRuns ? [command("stopScript", () => void api.stopScript(), "Stop the script")] : []),
      ...(withFile
        ? [
            command("findCursor", () => void showInPdf()),
            command("goToHeading", () => setPalette("@")),
            { label: "Go to a line", run: () => setPalette(":") },
            command("back", () => void travel("back")),
            command("forward", () => void travel("forward")),
            command("format", formatShown),
            command("definition", () => {
              const v = view.current;
              v?.focus();
              if (v) goFrom(v, v.state.selection.main.head, activeRef.current, followed);
            }),
            command("renameKey", renameKey),
            command("spelling", () => askSpelling.current(misspelledAt(view.current!, view.current!.state.selection.main.head))),
            inEditor("nextProblem"),
            inEditor("previousProblem"),
            inEditor("find"),
            inEditor("comment"),
            inEditor("bold"),
            inEditor("emphasise"),
            inEditor("wrapCommand"),
            inEditor("wrapEnvironment"),
            command("makeTable", tableFromSelection, "Turn the selected text into a table"),
            inEditor("selectNext"),
            inEditor("fold"),
            inEditor("unfold"),
            inEditor("foldAll"),
            inEditor("unfoldAll"),
            command("closeTab", () => active && void closeTab(active)),
            ...snippets.active.map((s) => ({
              label: `Snippet: ${s.name}  ${preview(s.text)}  (${s.set})`,
              run: () => {
                view.current?.focus();
                if (view.current) insertSnippet(s)(view.current);
              },
            })),
          ]
        : []),
      ...(project
        ? [
            command("goToFile", () => setPalette("")),
            command("search", searchFiles),
            command("replaceAll", replaceFiles),
            command("addFiles", () => chooseFiles(""), "Add files from elsewhere to the project"),
            command("commitBox", writeCommit, "Git: Write a commit message"),
            ...(git.status
              ? [
                  command("branches", () => (openSide("git"), git.setView("branches")), "Git: Switch, create or merge a branch"),
                  ...git.status.files.filter((f) => f.path === (diff?.path ?? active) && !f.conflict && !git.status!.merge).map((f) => command("discard", () => void git.discard(f), "Git: Discard the changes to this file")),
                  command("history", () => (openSide("git"), git.setView("history")), "Git: Show the history"),
                  ...(git.status.remote
                    ? [
                        command("pull", () => (openSide("git"), void git.pull()), "Git: Pull"),
                        command("push", () => (openSide("git"), void git.push()), "Git: Push"),
                      ]
                    : []),
                ]
              : []),
            command("reopenTab", () => void reopenTab().catch(fail)),
            command("citation", () => setPanel("citation"), "Add a citation from a DOI"),
            ...(main ? [command("saveTemplate", () => setPanel("template"), "Save this project as a template")] : []),
            command("preambleParts", () => openSettings("preambles"), "Preamble: Choose or import parts"),
            ...(settings ? [command("snippetSets", () => setShowSets(true), "Snippets: Choose the sets of this project")] : []),
            command("countWords", () => setPanel("count"), "Count words"),
            ...(pdf ? [command("findInPdf", searchPdf)] : []),
            command("toggleSide", () => setSideShown(!sideShown), "View: Side panel"),
            command("viewPdf", () => setPdfShown(!pdfShown), "View: PDF", pdfShown),
            command("viewProblems", () => toggleProblems(!showProblems), "View: Problems", showProblems),
            ...(script ? [command("viewScript", () => toggleScript(!showScript), "View: Script output", showScript)] : []),
            command("live", toggleLive, "Live compile", live),
          ]
        : []),
      command("settingsFile", () => openSettings("about"), "Settings: Save as a file, or load from one"),
      command("vim", () => setVimOn(!vim), "Vim mode", vim),
      command("relativeNumbers", () => setOption({ numbers: options.numbers === "relative" ? "on" : "relative" }), "Editor: Relative line numbers", options.numbers === "relative"),
      command("lineNumbers", () => setOption({ numbers: options.numbers === "off" ? "on" : "off" }), "Editor: Line numbers", options.numbers !== "off"),
      command("wrap", () => setOption({ wrap: !options.wrap }), "Editor: Wrap long lines", options.wrap),
      command("checkSpelling", () => setOption({ spelling: !options.spelling }), "Editor: Check spelling", options.spelling),
      command("showFormula", () => setOption({ formula: !options.formula }), "Editor: Show the formula at the cursor", options.formula),
      command("checkReferences", () => setOption({ references: !options.references }), "Editor: Check references", options.references),
      command("showSpaces", () => setOption({ spaces: options.spaces === "all" ? "none" : "all" }), "Editor: Show spaces and tabs", options.spaces === "all"),
      command("minimap", () => setOption({ minimap: !options.minimap }), "Editor: Minimap", options.minimap),
      command("indentGuides", () => setOption({ guides: !options.guides }), "Editor: Indentation guides", options.guides),
      command("biggerText", () => resizeText.current(1)),
      command("smallerText", () => resizeText.current(-1)),
      command("usualText", () => resizeText.current(0)),
      ...(["system", "light", "dark"] as const).map((mode) => ({
        id: ({ system: "systemMode", light: "lightMode", dark: "darkMode" } as const)[mode],
        label: `Appearance: ${{ system: "Like the system", light: "Light", dark: "Dark" }[mode]}`,
        on: appearance.mode === mode,
        run: () => appearance.setMode(mode),
      })),
      ...appearance.themes.map((t) => ({
        label: `Theme: ${t.name}`,
        on: appearance.theme.id === t.id,
        run: () => appearance.setThemeId(t.id),
      })),
      command("open", () => void pickProject()),
      command("openFile", () => void pickFile()),
      command("newProject", () => setPanel("new")),
      ...recentProjects().filter((r) => r.root !== project?.root).map((r) => ({
        label: `Open recent: ${r.name} (${r.root})`,
        run: () => void openProject(r.root),
      })),
      command("settings", () => setPanel("settings")),
      command("manual", () => void api.openManual().catch(fail), "Open the manual"),
      command("shortcuts", () => setPanel("shortcuts")),
    ];
  };
  commandsRef.current = commands;
  /** Those with a tab first, but not the one in front of the user. */
  const filesToOpen = () => {
    const recent = [...tabs].reverse().filter((p) => p !== active);
    const open = new Set(tabs);
    return [...recent, ...[...pathsIn(tree)].filter((p) => !open.has(p) && OPENABLE.test(p)), ...(active ? [active] : [])];
  };
  const columns = !showPdf
    ? `${panes.side}px minmax(0, 1fr)`
    : pdfSide === "left"
      ? `${panes.side}px ${panes.pdf}px minmax(0, 1fr)`
      : `${panes.side}px minmax(0, 1fr) ${panes.pdf}px`;

  return (
    <div className={"app pdf-" + (showPdf ? pdfSide : "hidden")} style={{ gridTemplateColumns: columns }}>
      <TopBar
        project={project?.name ?? null}
        side={showSide}
        onSide={() => setSideShown(!sideShown)}
        pdf={merging ? null : pdfShown}
        onPdf={() => setPdfShown(!pdfShown)}
        onOpen={() => void pickProject()}
        onFind={() => setPalette("")}
        onCommands={() => setPalette(">")}
        onShortcuts={() => setPanel("shortcuts")}
        onSettings={() => setPanel("settings")}
      />
      <nav className="side" aria-label="Project files" hidden={!showSide}>
        {project && (
          <SearchPanel
            key={project.root}
            hidden={sideTab !== "search" || !showSide}
            wanted={searchFor}
            version={tree}
            edited={editedTexts}
            onReplace={replaceFound}
            onOpen={(file, { line, column, length }) => void jumpTo({ file, line, column, length })}
          />
        )}
        {project && sideTab === "search" ? null : project && sideTab === "git" ? (
          <GitPanel git={git} shown={diff} onShow={(c) => void openDiff(c)} onCompile={() => void saveAllAndCompile()} />
        ) : (
          <>
            {project && (
              <FileTree
                key={project.root}
                entries={tree}
                active={picture ?? active}
                dirty={dirty}
                onOpen={openFile}
                onCreate={createEntry}
                onRename={renameEntry}
                onMove={moveEntry}
                onDuplicate={duplicateEntry}
                onAdd={chooseFiles}
                onTrash={(e) => void trashEntry(e)}
                more={fileActions}
              />
            )}
            {active && (
              <Outline
                items={outline}
                open={showOutline}
                current={crumbs.at(-1)?.line}
                onToggle={() => setShowOutline(!showOutline)}
                onJump={(line) => void jumpTo({ file: active, line })}
              />
            )}
          </>
        )}
        <div className="side-tabs" role="tablist" aria-label="Side panel">
          <button role="tab" aria-selected={sideTab === "files"} onClick={() => openSide("files")}>
            <Icon name="files" size={14} /> Files
          </button>
          <button role="tab" title={tip("Search in all files", "search")} aria-selected={sideTab === "search"} onClick={searchFiles}>
            <Icon name="search" size={14} /> Search
          </button>
          <button
            role="tab"
            aria-label={changed ? `Git, ${count(changed, "changed file")}` : "Git"}
            aria-selected={sideTab === "git"}
            onClick={() => openSide("git")}
          >
            <Icon name="branch" size={14} /> Git
            {changed > 0 && <span className="badge">{changed > 99 ? "99+" : changed}</span>}
          </button>
        </div>
      </nav>
      <main className="center">
        <div className="bar tab-bar" hidden={!project}>
          <div className="tabs">
            {tabs.map((p) => (
              <span key={p} className={"tab" + (p === active && !diff && !picture ? " active" : "")}>
                <button onClick={() => (leave(), show(p))} title={p} onAuxClick={(e) => e.button === 1 && void closeTab(p)}>
                  <FileIcon name={p} />
                  {p.split("/").pop()}
                  {dirty.has(p) && <span className="dot" title="Unsaved changes" />}
                </button>
                <button className="tool" aria-label={`Close ${p}`} title={tip("Close the tab", "closeTab")} onClick={() => void closeTab(p)}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
            {picture && (
              <span className="tab active">
                <button title={picture}><FileIcon name={picture} />{picture.split("/").pop()}</button>
                <button className="tool" aria-label="Close the picture" onClick={() => show(activeRef.current)}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            )}
            {diff && (
              <span className="tab active">
                <button title={diff.path}>
                  <span className="file-icon"><Icon name="branch" size={14} /></span>
                  {merging ? "Merging" : "Changes in"} {diff.path.split("/").pop()}
                </button>
                <button className="tool" aria-label="Close changes" onClick={() => show(activeRef.current)}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            )}
          </div>
          {active && !diff && !picture && languageOf(active) && (
            <button className="compile run" disabled={scriptRuns} title={tip("Save and run this script", "runScript")} onClick={() => void runScript()}>
              <Icon name="command" size={12} /> {scriptRuns ? "Running…" : "Run"}
            </button>
          )}
          {project &&
            (compiling ? (
              <button className="compile due" onClick={() => void api.cancelCompile()}>
                <Icon name="stop" size={12} /> Stop
              </button>
            ) : (
              <button
                className={"compile" + (behind ? " due" : "")}
                title={tip(behind ? "The PDF is out of date. Save and compile" : "Save and compile", "compile")}
                onClick={() => void saveAllAndCompile()}
              >
                <Icon name="play" size={12} /> Compile
              </button>
            ))}
        </div>
        {message && (
          <p className="notice error" role="alert">
            <span className="grow">{message}</span>
            <button onClick={() => setMessage(null)}>Dismiss</button>
          </p>
        )}
        {done && (
          <p className="notice" role="status">
            <span className="grow">{done.text}</span>
            {done.undo && <button onClick={() => void done.undo!()}>Undo</button>}
            {done.act && <button onClick={() => void done.act!.run()}>{done.act.label}</button>}
            <button onClick={() => setDone(null)}>Dismiss</button>
          </p>
        )}
        {active && !diff && !picture && (
          <Crumbs path={active} headings={crumbs} onHeadings={() => setPalette("@")} onJump={(line) => void jumpTo({ file: active, line })} />
        )}
        <div className="editor" ref={host} hidden={!active || diff !== null || picture !== null} />
        {picture && <Picture key={picture} path={picture} version={tree} />}
        <Suspense fallback={<div className="diff" />}>
          {merging && (
            <MergeView key={`${diff.path} ${git.status!.merge?.title}`} path={diff.path} merge={git.status!.merge!} git={git} keep={keepMerge} />
          )}
          {diff && !merging && <DiffView key={`${diff.commit?.id} ${diff.path}`} shown={diff} git={git} onEdit={() => void openFile(diff.path)} />}
        </Suspense>
        {showProblems && result && (
          <ProblemsPanel
            result={result}
            onJump={(d) => void jumpTo(d)}
            onClose={() => setShowProblems(false)}
            onSettings={() => openSettings("project")}
            onDownloadPackages={packages.progress ? null : () => (packages.download(), openSettings("pdf"))}
          />
        )}
        {showScript && script && project && (
          <ScriptPanel
            run={script}
            root={project.root}
            onJump={(at) => void jumpTo(at)}
            onRun={() => void runScript(true)}
            onStop={() => void api.stopScript()}
            onSettings={() => openSettings("scripts")}
            onClose={() => setShowScript(false)}
          />
        )}
        {!active && !diff && !picture && (
          <div className="empty">
            {project ? (
              <>
                <p>Choose a file on the left to start editing.</p>
                <dl className="keys">
                  {(["goToFile", "commands", "compile", "commitBox", "shortcuts"] as const).map((id) => (
                    <div key={id}>
                      <dt>{SHORTCUTS[id].what}</dt>
                      <dd><kbd>{keyOf(id)}</kbd></dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <Welcome onNew={() => setPanel("new")} onPick={() => void pickProject()} onFile={() => void pickFile()} onManual={() => void api.openManual().catch(fail)} onOpen={(root) => void openProject(root)} />
            )}
          </div>
        )}
      </main>
      <Suspense fallback={<section className="pdf" hidden={!showPdf} />}>
        <PdfPane
          data={pdf?.data ?? null}
          path={pdf && project ? `${project.root}/${pdf.path}` : null}
          name={documents.length > 1 && main ? main : null}
          hint={compiling && downloads ? "Downloading the packages this document needs. That happens once, and later compiles take seconds." : result?.empty ? "The document has no text yet. Write something and compile it to see it here." : "Your PDF appears here after compiling."}
          hidden={!showPdf}
          spot={spot}
          find={findInPdf}
          onFindCursor={active ? showInPdf : null}
          onPick={showSource}
          onSave={savePdf}
          onOpen={openPdf}
          onVisit={visit}
        />
      </Suspense>
      {showSide && (
        <Divider
          label="Resize file list"
          at={EDGE + panes.side}
          size={panes.side}
          min={MIN_SIDE}
          max={panes.maxSide}
          onMove={(x) => setSizes({ ...sizes, side: fitPanes({ ...sizes, side: x - EDGE }, room, showPdf).side })}
          onReset={() => setSizes({ ...sizes, side: DEFAULT_SIZES.side })}
        />
      )}
      {showPdf && (
        <Divider
          label="Resize PDF"
          at={pdfSide === "left" ? EDGE + panes.side + panes.pdf : windowWidth - panes.pdf}
          size={panes.pdf}
          min={panes.minPdf}
          max={panes.maxPdf}
          onMove={(x) => {
            const width = pdfSide === "left" ? x - EDGE - panes.side : windowWidth - x;
            const { pdf, rest } = fitPanes({ side: panes.side, pdf: width / panes.rest }, room, true, showSide);
            setSizes({ ...sizes, pdf: pdf / rest });
          }}
          onReset={() => setSizes({ ...sizes, pdf: DEFAULT_SIZES.pdf })}
        />
      )}
      {project && <footer className="bar status">
        {!diff && !picture && <VimMode />}
        {git.status && (
          <button title="Show the Git panel" onClick={() => openSide("git")}>
            <Icon name="branch" size={13} /> {git.status.branch ?? git.status.head}
          </button>
        )}
        {conflict ? (
          <button className="grow left error" role="alert" onClick={() => void (live ? saveAllAndCompile() : saveAll())}>
            {live ? "Live compile is paused" : "Not saved"}: {conflict} also changed outside Meranti. Click here{keyOf("compile") && ` or press ${keyOf("compile")}`} to choose.
          </button>
        ) : (
          <span className="grow">
            {compiling ? (
              <span className="busy" role="status">{downloads ? `Downloading packages: ${count(downloads, "file")}` : "Compiling…"}</span>
            ) : (
              result && (
                <button
                  aria-expanded={showProblems}
                  aria-label={`${result.pdf ? "" : result.empty ? "No text yet: " : "No PDF made: "}${count(errors, "error")}, ${count(warnings, "warning")}`}
                  title="Show or hide the problems"
                  onClick={() => toggleProblems(!showProblems)}
                >
                  <span className={errors ? "error" : ""}><Icon name="error" size={13} /> {errors}</span>
                  <span className={warnings ? "warning" : ""}><Icon name="warning" size={13} /> {warnings}</span>
                  {result.pdf ? `${(result.millis / 1000).toFixed(1)} s` : result.empty ? "No text yet" : "No PDF made"}
                </button>
              )
            )}
            {!compiling && result && !result.settled && (
              <button title={tip("Compile fully to update them", "compile")} onClick={() => void saveAllAndCompile()}>
                References and page numbers may be out of date
              </button>
            )}
          </span>
        )}
        {script && (
          <button aria-expanded={showScript} title="Show or hide what the script printed" onClick={() => toggleScript(!showScript)}>
            <span className={scriptRuns ? "busy" : failed(script) ? "error" : ""}>{script.path.split("/").pop()}: {outcome(script).toLowerCase()}</span>
          </button>
        )}
        {packages.progress && (
          <button onClick={() => openSettings("pdf")}>
            Packages: {packages.progress.done} of {packages.progress.total}
          </button>
        )}
        {settings && <SnippetButton of={snippets} open={showSets} onClick={() => setShowSets(!showSets)} />}
        {active && !diff && !picture && <CursorButton onClick={() => setPalette(":")} />}
        {project && (
          <button
            role="switch"
            aria-checked={live}
            className="switch"
            title="Save and compile shortly after you stop typing"
            onClick={toggleLive}
          >
            Live
          </button>
        )}
      </footer>}
      {showSets && project && settings && (
        <SnippetMenu
          of={snippets}
          project={project.name}
          onSettings={(set) => openSettings("snippets", set)}
          onClose={(back) => (setShowSets(false), back && view.current?.focus())}
        />
      )}
      {palette !== null && (
        <Palette
          key={palette}
          start={palette}
          files={filesToOpen()}
          commands={commands()}
          headings={active && view.current ? structureOf(view.current.state.doc).headings : []}
          file={active}
          read={async (path) => {
            const open = stateOf(path);
            return open ? docText(open) : api.readText(path);
          }}
          lines={active && view.current ? view.current.state.doc.lines : 0}
          onFile={(path) => void openFile(path)}
          onLine={(line) => void jumpTo({ file: active, line })}
          onClose={() => setPalette(null)}
        />
      )}
      {asked && (
        <MenuList
          at={asked.word}
          note={asked.found.length === 0 ? "No suggestions" : undefined}
          onClose={() => (setAsked(null), view.current?.focus())}
          items={[
            ...asked.found.map((right) => ({ label: right, run: () => correct(asked, right) })),
            { label: "Add to my words", apart: true, run: () => spell.add(asked.word.text, false) },
            { label: "Add to this project's words", run: () => spell.add(asked.word.text, true) },
          ]}
        />
      )}
      {renaming && (
        <RenameKeyDialog
          of={renaming}
          find={(to) => api.renameKey(renaming.kind, renaming.name, to, editedTexts())}
          onRename={(changes, to) => void changeFiles(changes, `Renamed ${renaming.name} to ${to}, ${extent(changes)}.`)}
          onClose={() => (setRenaming(null), view.current?.focus())}
        />
      )}
      {panel === "citation" && (
        <CitationDialog
          files={[...pathsIn(tree)].filter((p) => /\.bib$/i.test(p))}
          read={textOf}
          canCite={active !== null && IS_LATEX.test(active) && !covered.current}
          onAdd={(file, key, entry, cite) => void addCitation(file, key, entry, cite)}
          onClose={() => (setPanel(null), view.current?.focus())}
        />
      )}
      {panel === "new" && <NewProjectDialog snippets={snippets} preambles={preambles} onOpen={(root, parts) => void openNew(root, parts)} onClose={() => (setPanel(null), view.current?.focus())} />}
      {panel === "template" && project && (
        <SaveTemplateDialog
          name={project.name}
          main={main ?? ""}
          onSave={async (name, whole) => {
            // Made of what is on disk.
            if (!(await saveAll())) throw new Error("Not all files could be saved.");
            await api.saveTemplate(main ?? "", name, whole, snippets.ofProject ?? snippets.defaults);
            setDone({ text: `Saved ${name.trim()} as a template. It is in the list for new projects${keyOf("newProject") && ` (${keyOf("newProject")})`}.` });
          }}
          onClose={() => (setPanel(null), view.current?.focus())}
        />
      )}
      {panel === "count" && <CountDialog file={counted()} count={countAll} onClose={() => (setPanel(null), view.current?.focus())} />}
      {panel === "shortcuts" && <ShortcutsDialog changes={keys} vim={vim} onChange={storeKeys} onClose={() => setPanel(null)} />}
      {panel === "settings" && (
        <SettingsDialog
          section={section}
          onSection={setSection}
          options={options}
          spell={spell}
          onOption={setOption}
          appearance={appearance}
          vim={vim}
          onVim={setVimOn}
          live={live}
          onLive={toggleLive}
          pdf={pdfPlace}
          onPdf={placePdf}
          packages={packages}
          settings={settings}
          onSettings={(next) => void changeSettings(next)}
          texFiles={texFiles}
          projectName={project?.name ?? null}
          snippets={snippets}
          snippetSet={snippetSet}
          preambles={preambles}
          projectParts={project && main ? { name: project.name, main, used: () => partsUsed(main), add: (parts) => addParts(main, parts), remove: (id) => removePart(main, id), replace: (part) => replacePart(main, part) } : null}
          programs={programs}
          onPrograms={storePrograms}
          onShortcuts={() => setPanel("shortcuts")}
          onClose={() => (setSnippetSet(undefined), setPanel((p) => (p === "settings" ? null : p)))}
        />
      )}
    </div>
  );
}
