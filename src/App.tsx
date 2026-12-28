import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { startCompletion } from "@codemirror/autocomplete";
import { foldAll, unfoldAll } from "@codemirror/language";
import { openSearchPanel } from "@codemirror/search";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { api, type CompileResult, type Diagnostic, type Entry, type OutlineItem, type PdfSpot, type ProjectInfo, type Settings } from "./api";
import { isChanged, makeBuffer, setSaved, type Buffer } from "./buffer";
import { Crumbs } from "./Crumbs";
import { Divider } from "./Divider";
import { links } from "./editor/links";
import { headingsAt, structureOf, type Heading } from "./editor/structure";
import { changeMarks, compareWith } from "./editor/changes";
import { showProblems as markProblems } from "./editor/problems";
import { cursorPlace, placeOf } from "./editor/place";
import { setVim, vimActions, vimWants } from "./editor/vim";
import { createEditorState, docText } from "./editor/setup";
import { FileTree } from "./FileTree";
import type { Shown } from "./git/DiffView";
import { GitPanel } from "./git/GitPanel";
import { useGit } from "./git/useGit";
import { FileIcon, Icon } from "./Icon";
import { DEFAULT_SIZES, MIN_SIDE, EDGE, fitPanes, isSizes } from "./layout";
import { Jumps, type Place } from "./jumps";
import { Outline } from "./Outline";
import { Palette, type Command } from "./Palette";
import { isWithin, movedPath } from "./paths";
import { isBoolean, isSide, isSideTab, usePref, type Side, type SideTab } from "./prefs";
import { ProblemsPanel } from "./ProblemsPanel";
import { keepSession, openedProject, recentProjects } from "./session";
import { Welcome } from "./Welcome";
import { SearchPanel, type SearchFor } from "./SearchPanel";
import { CursorButton, VimMode } from "./StatusCursor";
import { SideHead } from "./SideHead";
import { SettingsDialog } from "./SettingsDialog";
import { SHORTCUTS, matches, tip, type ShortcutId } from "./shortcuts";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { useAppearance } from "./useAppearance";
import { usePackages } from "./usePackages";

// Loaded after the window has drawn; together they are most of the program.
const PdfPane = lazy(() => import("./pdf/PdfPane").then((m) => ({ default: m.PdfPane })));
const DiffView = lazy(() => import("./git/DiffView").then((m) => ({ default: m.DiffView })));
const MergeView = lazy(() => import("./merge/MergeView").then((m) => ({ default: m.MergeView })));

/** How long typing must pause before a live compile. */
const LIVE_DELAY = 800;
/** Live compile does quick builds once a full one takes longer than this. */
const SLOW_BUILD = 3000;
const OUTLINE_DELAY = 400;

/** Files that make sense in the editor or the PDF pane; all others are only in the file list. */
const OPENABLE = /(\.(tex|ltx|bib|sty|cls|bst|bbx|cbx|def|cfg|clo|tikz|pgf|txt|md|csv|dat|toml|pdf)|(^|\/)[^.]+|(^|\/)\.git(ignore|attributes))$/i;

const EDITOR_COMMANDS = { find: openSearchPanel, foldAll, unfoldAll, suggest: startCompletion };

const pathsIn = (entries: Entry[]): Set<string> =>
  new Set(entries.flatMap((e) => (e.children ? [...pathsIn(e.children)] : [e.path])));

export default function App() {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [tree, setTree] = useState<Entry[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [dirty, setDirty] = useState<ReadonlySet<string>>(new Set());
  const [pdf, setPdf] = useState<{ path: string; data: ArrayBuffer } | null>(null);
  /** Place in the PDF to scroll to; a new object each time. */
  const [spot, setSpot] = useState<PdfSpot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [compiling, setCompiling] = useState(false);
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
  const [showProblems, setShowProblems] = useState(false);
  const [pdfSide, setPdfSide] = usePref<Side>("pdf.side", "right", isSide);
  const [pdfShown, setPdfShown] = usePref("pdf.shown", true, isBoolean);
  const appearance = useAppearance();
  const [vim, setVimOn] = usePref("editor.vim", false, isBoolean);
  /** Shown over the app. */
  const [panel, setPanel] = useState<"settings" | "shortcuts" | null>(null);
  const packages = usePackages();
  const [live, setLive] = usePref("live", false, isBoolean);
  /** File that stopped live compile because it also changed on disk. */
  const [conflict, setConflict] = useState<string | null>(null);
  const [sizes, setSizes] = usePref("panes", DEFAULT_SIZES, isSizes);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const buffers = useRef(new Map<string, Buffer>());
  const activeRef = useRef<string | null>(null);
  const pdfPath = useRef<string | null>(null);
  pdfPath.current = pdf?.path ?? null;
  /** What the last build found, for marking lines in every open file. */
  const problems = useRef<readonly Diagnostic[]>([]);
  const liveRef = useRef(live);
  liveRef.current = live;
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const projectRef = useRef(project);
  projectRef.current = project;
  const liveTimer = useRef(0);
  const liveCompile = useRef<() => Promise<void>>(async () => {});

  const fail = useCallback((e: unknown) => setMessage(String(e)), []);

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
    refreshDirty();
    refreshOutline(OUTLINE_DELAY);
    if (!liveRef.current) return;
    clearTimeout(liveTimer.current);
    liveTimer.current = window.setTimeout(() => void liveCompile.current(), LIVE_DELAY);
  }, [refreshDirty, refreshOutline]);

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
  const goTo = useRef<(to: { file: string | null; line: number | null }) => Promise<void>>(async () => {});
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
            (to) => (to ? void goTo.current(to) : setMessage("There is nothing to go to from here.")),
          ),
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

  useLayoutEffect(() => {
    const effects = setVim(vim);
    for (const [path, buf] of buffers.current) {
      if (path === activeRef.current && view.current) view.current.dispatch({ effects });
      else buf.state = buf.state.update({ effects }).state;
    }
  }, [vim]);

  const show = useCallback((path: string | null) => {
    const v = view.current;
    if (!v) return;
    setDiff(null);
    const prev = activeRef.current && buffers.current.get(activeRef.current);
    if (prev) prev.state = v.state;
    if (path !== activeRef.current) setOutline(null);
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

  /** With `quiet`, a file that also changed on disk is left alone and reported in the status bar. */
  const save = useCallback(
    (path: string, quiet = false): Promise<boolean> =>
      queued(async () => {
        const buf = buffers.current.get(path);
        const state = stateOf(path);
        if (!buf || !state) return true;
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
              `${path} was changed outside Underleaf since you opened it. Replace it with your version?`,
              { title: "File changed on disk", kind: "warning", okLabel: "Replace", cancelLabel: "Cancel" },
            );
            if (!overwrite) return false;
            ok = await api.writeText(path, text, null);
          }
          if (ok) {
            setSaved(buf, text, state);
            resolved();
          }
          refreshDirty();
          return ok;
        } catch (e) {
          fail(e);
          return false;
        }
      }),
    [fail, queued, refreshDirty, stateOf],
  );

  const saveAll = useCallback(
    async (quiet = false) => {
      clearTimeout(liveTimer.current);
      for (const path of [...buffers.current.keys()]) if (!(await save(path, quiet))) return false;
      return true;
    },
    [save],
  );

  const buildId = useRef(0);
  /** Whether the last full build took long. */
  const slow = useRef(false);
  /** `quiet` is for builds the user didn't ask for. */
  const compile = useCallback(async (quiet = false) => {
    const id = ++buildId.current;
    setCompiling(true);
    try {
      const quick = quiet && slow.current;
      const r = await api.compile(quick);
      if (id !== buildId.current || r.cancelled) return;
      if (!quick) slow.current = r.millis > SLOW_BUILD;
      setResult(r);
      setProblems(r.diagnostics);
      // Half-typed commands are often errors; don't open a panel over them.
      if (!quiet && (r.hint || r.diagnostics.some((d) => d.severity === "error"))) setShowProblems(true);
      // On failure keep showing the last good PDF.
      if (r.pdf) {
        const data = await api.readBinary(r.pdf);
        if (id === buildId.current) setPdf({ path: r.pdf, data });
      }
    } catch (e) {
      if (id === buildId.current) fail(e);
    } finally {
      if (id === buildId.current) setCompiling(false);
    }
  }, [fail, setProblems]);

  const saveAllAndCompile = useCallback(async () => {
    if (await saveAll()) await compile();
  }, [compile, saveAll]);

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
        setSettings(next);
        await saveAllAndCompile();
      } catch (e) {
        fail(e);
      }
    },
    [fail, saveAllAndCompile],
  );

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
      if (!found) return setMessage(`Nothing in this PDF comes from ${file}.`);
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
      // Live compile would have saved this in a moment; don't ask about it.
      if (liveRef.current && isDirty(path) && (await saveAll(true))) void compile(true);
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
      if (activeRef.current === path) show(order[at + 1] ?? order[at - 1] ?? null);
      buffers.current.delete(path);
      void api.releaseText(path).catch(console.error);
      setConflict((c) => (c === path ? null : c));
      setTabs((t) => t.filter((p) => p !== path));
      refreshDirty();
    },
    [compile, isDirty, refreshDirty, saveAll, show],
  );

  const createEntry = useCallback(
    async (path: string, folder: boolean) => {
      await api.createEntry(path, folder);
      setTree(await api.listFiles());
      if (!folder) await openFile(path);
    },
    [openFile],
  );

  /** After files moved: the settings may name one of them. `to` is null if they are gone. */
  const followMain = useCallback(async (from: string, to: string | null) => {
    try {
      const now = await api.getSettings();
      if (now.main && isWithin(now.main, from)) {
        now.main = to && movedPath(now.main, from, to);
        await api.setSettings(now);
      }
      setSettings(now);
    } catch (e) {
      fail(e);
    }
    setTree(await api.listFiles());
  }, [fail]);

  const renameEntry = useCallback(
    async (from: string, to: string) => {
      const inside = () => [...buffers.current.keys()].filter((p) => isWithin(p, from));
      for (const path of inside()) if (!(await save(path))) throw `${path} wasn't saved, so nothing was renamed.`;
      if (diffRef.current && isWithin(diffRef.current.path, from)) setDiff(null);
      // Queued, so no save can bring back a file under its old name.
      await queued(async () => {
        await api.renameEntry(from, to);
        const moved = (path: string) => movedPath(path, from, to) ?? path;
        const v = view.current;
        for (const path of inside()) void api.releaseText(path).catch(console.error);
        const follow = (d: Diagnostic) => (d.file ? { ...d, file: moved(d.file) } : d);
        problems.current = problems.current.map(follow);
        setResult((r) => r && { ...r, diagnostics: r.diagnostics.map(follow) });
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
      await followMain(from, to);
      refreshDirty();
      refreshOutline();
    },
    [followMain, makeState, queued, refreshDirty, refreshOutline, save, stateOf],
  );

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
    keepSession(root, { tabs: open, active: activeRef.current });
  }, [stateOf]);

  const confirmDiscardAll = useCallback(async () => {
    rememberSession();
    await keepMerge.current();
    if (liveRef.current) await saveAll(true);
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
    async (path: string) => {
      try {
        if (!(await confirmDiscardAll())) return;
        // Queued, so no save from the old project can land in the new one.
        const info = await queued(async () => {
          const opened = await api.openProject(path);
          show(null);
          buffers.current.clear();
          committed.current.clear();
          jumps.current.clear();
          problems.current = [];
          return opened;
        });
        // Before anything is shown, as that is remembered in its place.
        const last = openedProject(info.root, info.name);
        setTabs([]);
        setDirty(new Set());
        setPdf(null);
        setSpot(null);
        setSearchFor(null);
        setMessage(null);
        setConflict(null);
        clearTimeout(liveTimer.current);
        setProject(info);
        setTree(info.tree);
        buildId.current++;
        setCompiling(false);
        setResult(null);
        setShowProblems(false);
        const loaded = await api.getSettings().catch((e) => (fail(e), null));
        setSettings(loaded);
        const main = loaded?.main ?? info.mainFile;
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
        setTabs([...buffers.current.keys()]);
        const first = last.active && buffers.current.has(last.active) ? last.active : [...buffers.current.keys()][0] ?? main;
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
    [compile, confirmDiscardAll, fail, loadFile, makeState, queued, show],
  );

  // The window may also be closed by a crash or a shutdown.
  useEffect(() => {
    if (!project) return;
    const timer = setInterval(rememberSession, 15_000);
    rememberSession();
    return () => clearInterval(timer);
  }, [active, project, rememberSession, tabs]);

  const pickProject = useCallback(async () => {
    const path = await open({ directory: true, title: "Open a LaTeX project" });
    if (path) await openProject(path);
  }, [openProject]);

  /** Pick up outside edits, but never over the user's unsaved work. */
  const syncFromDisk = useCallback(async () => {
    try {
      setTree(await api.listFiles());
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
      if (pdfPath.current && !pdfPath.current.startsWith(".underleaf/")) {
        const path = pdfPath.current;
        const data = await api.readBinary(path).catch(() => null);
        if (data && pdfPath.current === path) setPdf({ path, data });
      }
      refreshDirty();
    } catch (e) {
      fail(e);
    }
  }, [fail, makeState, queued, refreshDirty, refreshOutline, stateOf, trackCursor]);

  /** Another branch may lack files that are open, or use other settings. */
  const reload = useCallback(async () => {
    await syncFromDisk();
    try {
      const paths = pathsIn(await api.listFiles());
      for (const path of [...buffers.current.keys()]) if (!paths.has(path) && !isDirty(path)) await closeTab(path);
      setSettings(await api.getSettings());
    } catch (e) {
      fail(e);
    }
  }, [closeTab, fail, isDirty, syncFromDisk]);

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
    api.startupProject().then((p) => (p ? openProject(p) : undefined), fail);
  }, [fail, openProject]);

  useEffect(() => {
    const un = api.onFilesChanged(() => {
      void syncFromDisk();
      void git.refresh();
    });
    return () => void un.then((f) => f());
  }, [git.refresh, syncFromDisk]);

  useEffect(() => {
    const un = getCurrentWindow().onCloseRequested(async (e) => {
      if (!(await confirmDiscardAll())) e.preventDefault();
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
  const editedTexts = () =>
    Object.fromEntries([...buffers.current.keys()].filter(isDirty).map((path) => [path, docText(stateOf(path)!)]));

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
      if (matches(e, "commitBox") && projectRef.current) writeCommit();
      else if (matches(e, "search") && projectRef.current) searchFiles();
      else if (matches(e, "goToFile")) setPalette(projectRef.current ? "" : ">");
      else if (matches(e, "commands")) setPalette(">");
      else if (matches(e, "goToHeading")) setPalette("@");
      else if (matches(e, "back")) void travel("back");
      else if (matches(e, "forward")) void travel("forward");
      else if (matches(e, "nextTab")) switchTab(1);
      else if (matches(e, "previousTab")) switchTab(-1);
      else if (matches(e, "toggleSide")) setSideShown(!sideShown);
      else if (matches(e, "commit") && (e.target as Element).closest?.(".commit")) return; // Same keys as compiling.
      else if (matches(e, "compile")) void saveAllAndCompile();
      else if (matches(e, "findCursor")) void showInPdf();
      else if (matches(e, "open")) void pickProject();
      else if (matches(e, "settings")) setPanel("settings");
      else if (matches(e, "shortcuts")) setPanel("shortcuts");
      else if (matches(e, "closeTab") && diffRef.current) show(activeRef.current);
      else if (matches(e, "closeTab") && activeRef.current) void closeTab(activeRef.current);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    // Capture phase: the editor binds Ctrl+Enter to "insert blank line".
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [closeTab, pickProject, saveAllAndCompile, searchFiles, setSideShown, show, showInPdf, sideShown, switchTab, travel, writeCommit]);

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

  const merging = !!diff && !diff.commit && !!git.status?.files.find((f) => f.path === diff.path)?.conflict;
  /** The PDF doesn't show the text as it is now. */
  const behind = dirty.size > 0 || (!!result && (!result.pdf || !result.settled));
  // Three texts side by side need the room.
  const showPdf = pdfShown && !merging && !!project;
  const room = windowWidth - EDGE;
  const showSide = sideShown && !!project;
  const panes = fitPanes(sizes, room, showPdf, showSide);

  const commands = (): Command[] => {
    const command = (id: ShortcutId, run: () => void, label: string = SHORTCUTS[id].what): Command => ({ label, keys: SHORTCUTS[id].keys[0], run });
    const inEditor = (id: "find" | "foldAll" | "unfoldAll" | "suggest") => command(id, () => {
      const v = view.current;
      v?.focus();
      if (v) EDITOR_COMMANDS[id](v);
    });
    const withFile = active !== null && !diff;
    return [
      ...(project ? [command("compile", () => void saveAllAndCompile())] : []),
      ...(withFile
        ? [
            command("findCursor", () => void showInPdf()),
            command("goToHeading", () => setPalette("@")),
            { label: "Go to a line", run: () => setPalette(":") },
            command("back", () => void travel("back")),
            command("forward", () => void travel("forward")),
            inEditor("find"),
            inEditor("foldAll"),
            inEditor("unfoldAll"),
          ]
        : []),
      ...(project
        ? [
            command("goToFile", () => setPalette("")),
            command("search", searchFiles),
            command("commitBox", writeCommit, "Git: Write a commit message"),
            ...(git.status
              ? [
                  { label: "Git: Switch, create or merge a branch", run: () => (openSide("git"), git.setView("branches")) },
                  { label: "Git: Show the history", run: () => (openSide("git"), git.setView("history")) },
                  ...(git.status.remote
                    ? [
                        { label: "Git: Pull", run: () => (openSide("git"), void git.pull()) },
                        { label: "Git: Push", run: () => (openSide("git"), void git.push()) },
                      ]
                    : []),
                ]
              : []),
            command("toggleSide", () => setSideShown(!sideShown), "View: Side panel"),
            { label: "View: PDF", on: pdfShown, run: () => setPdfShown(!pdfShown) },
            { label: "View: Problems", on: showProblems, run: () => setShowProblems(!showProblems) },
            { label: "Live compile", on: live, run: toggleLive },
          ]
        : []),
      { label: "Vim mode", on: vim, run: () => setVimOn(!vim) },
      ...(["system", "light", "dark"] as const).map((mode) => ({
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
      ...recentProjects().filter((r) => r.root !== project?.root).map((r) => ({
        label: `Open recent: ${r.name} (${r.root})`,
        run: () => void openProject(r.root),
      })),
      command("settings", () => setPanel("settings")),
      command("shortcuts", () => setPanel("shortcuts")),
    ];
  };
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
      <nav className="side" aria-label="Project files" hidden={!showSide}>
        {sideTab !== "files" && <SideHead name={project?.name ?? ""} onOpen={pickProject} />}
        {project && (
          <SearchPanel
            key={project.root}
            hidden={sideTab !== "search" || !showSide}
            wanted={searchFor}
            version={tree}
            edited={editedTexts}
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
                project={project.name}
                onOpenFolder={pickProject}
                entries={tree}
                active={active}
                dirty={dirty}
                onOpen={openFile}
                onCreate={createEntry}
                onRename={renameEntry}
                onTrash={(e) => void trashEntry(e)}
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
              <span key={p} className={"tab" + (p === active && !diff ? " active" : "")}>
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
        {active && !diff && (
          <Crumbs path={active} headings={crumbs} onHeadings={() => setPalette("@")} onJump={(line) => void jumpTo({ file: active, line })} />
        )}
        <div className="editor" ref={host} hidden={!active || diff !== null} />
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
            onSettings={() => setPanel("settings")}
            onDownloadPackages={packages.progress ? null : () => (packages.download(), setPanel("settings"))}
          />
        )}
        {!active && !diff && (
          <div className="empty">
            {project ? (
              <>
                <p>Choose a file on the left to start editing.</p>
                <dl className="keys">
                  {(["goToFile", "commands", "compile", "commitBox", "shortcuts"] as const).map((id) => (
                    <div key={id}>
                      <dt>{SHORTCUTS[id].what}</dt>
                      <dd><kbd>{SHORTCUTS[id].keys[0]}</kbd></dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <Welcome onPick={() => void pickProject()} onOpen={(root) => void openProject(root)} />
            )}
          </div>
        )}
      </main>
      <Suspense fallback={<section className="pdf" hidden={!showPdf} />}>
        <PdfPane
          data={pdf?.data ?? null}
          hidden={!showPdf}
          spot={spot}
          onFindCursor={active ? showInPdf : null}
          onPick={showSource}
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
      <footer className="bar status">
        {project && (
          <button className="tool" aria-label="Side panel" aria-pressed={showSide} title={tip(showSide ? "Hide the side panel" : "Show the side panel", "toggleSide")} onClick={() => setSideShown(!sideShown)}>
            <Icon name="sidebar" size={14} />
          </button>
        )}
        {!diff && <VimMode />}
        {git.status && (
          <button title="Show the Git panel" onClick={() => openSide("git")}>
            <Icon name="branch" size={13} /> {git.status.branch ?? git.status.head}
          </button>
        )}
        {conflict ? (
          <button className="grow left error" role="alert" onClick={() => void saveAllAndCompile()}>
            Live compile is paused: {conflict} also changed outside Underleaf. Click here or press {SHORTCUTS.compile.keys[0]} to choose.
          </button>
        ) : (
          <span className="grow">
            {compiling ? (
              <span className="busy" role="status">Compiling…</span>
            ) : (
              result && (
                <button
                  aria-expanded={showProblems}
                  aria-label={`${result.pdf ? "" : "No PDF made: "}${count(errors, "error")}, ${count(warnings, "warning")}`}
                  title="Show or hide the problems"
                  onClick={() => setShowProblems((s) => !s)}
                >
                  <span className={errors ? "error" : ""}><Icon name="error" size={13} /> {errors}</span>
                  <span className={warnings ? "warning" : ""}><Icon name="warning" size={13} /> {warnings}</span>
                  {result.pdf ? `${(result.millis / 1000).toFixed(1)} s` : "No PDF made"}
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
        {packages.progress && (
          <button onClick={() => setPanel("settings")}>
            Packages: {packages.progress.done} of {packages.progress.total}
          </button>
        )}
        {active && !diff && <CursorButton onClick={() => setPalette(":")} />}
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
        {project && !merging && (
          <button className="tool" aria-label="PDF" aria-pressed={pdfShown} title={pdfShown ? "Hide the PDF" : "Show the PDF"} onClick={() => setPdfShown(!pdfShown)}>
            <Icon name="preview" size={14} />
          </button>
        )}
        <button className="tool" aria-label="Keyboard shortcuts" title={tip("Keyboard shortcuts", "shortcuts")} onClick={() => setPanel("shortcuts")}>
          <Icon name="keyboard" size={14} />
        </button>
        <button className="tool" aria-label="Settings" title={tip("Settings", "settings")} onClick={() => setPanel("settings")}>
          <Icon name="settings" size={14} />
        </button>
      </footer>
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
      {panel === "shortcuts" && <ShortcutsDialog onClose={() => setPanel(null)} />}
      {panel === "settings" && (
        <SettingsDialog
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
          onShortcuts={() => setPanel("shortcuts")}
          onClose={() => setPanel((p) => (p === "settings" ? null : p))}
        />
      )}
    </div>
  );
}
