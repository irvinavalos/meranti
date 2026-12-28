import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { api, type CompileResult, type Diagnostic, type Entry, type OutlineItem, type PdfSpot, type ProjectInfo, type Settings } from "./api";
import { isChanged, makeBuffer, setSaved, type Buffer } from "./buffer";
import { Divider } from "./Divider";
import { changeMarks, compareWith } from "./editor/changes";
import { showProblems as markProblems } from "./editor/problems";
import { setVim, vimActions, vimWants } from "./editor/vim";
import { createEditorState, docText } from "./editor/setup";
import { FileTree } from "./FileTree";
import type { Shown } from "./git/DiffView";
import { GitPanel } from "./git/GitPanel";
import { useGit } from "./git/useGit";
import { Icon } from "./Icon";
import { DEFAULT_SIZES, MIN_SIDE, RAIL, fitPanes, isSizes } from "./layout";
import { Outline } from "./Outline";
import { isWithin, movedPath } from "./paths";
import { isBoolean, isSide, isSideTab, usePref, type Side, type SideTab } from "./prefs";
import { ProblemsPanel } from "./ProblemsPanel";
import { SettingsDialog } from "./SettingsDialog";
import { SHORTCUTS, matches, tip } from "./shortcuts";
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

  /** Open files as they are in the last commit. */
  const committed = useRef(new Map<string, string | null>());
  const showChanges = useRef<(change: Shown) => Promise<void>>(async () => {});
  const makeState = useCallback(
    (path: string, text: string, from?: EditorState) => {
      const state = createEditorState(
        path,
        text,
        [
          EditorView.updateListener.of((u) => u.docChanged && onEdit()),
          changeMarks(() => activeRef.current && void showChanges.current({ path: activeRef.current })),
        ],
        from,
      );
      const marked = state.update(markProblems(state, path, problems.current)).state;
      return marked.update({ effects: compareWith(committed.current.get(path) ?? null) }).state;
    },
    [onEdit],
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
  }, [refreshOutline]);

  const openFile = useCallback(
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
    async (d: { file: string | null; line: number | null }) => {
      if (!d.file) return;
      await openFile(d.file);
      const v = view.current;
      if (!v || !d.line || activeRef.current !== d.file) return;
      const line = v.state.doc.line(Math.min(d.line, v.state.doc.lines));
      v.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: "center" }),
      });
    },
    [openFile],
  );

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
      for (const p of inside()) await closeTab(p);
      setPdf((p) => (p && isWithin(p.path, path) ? null : p));
      await followMain(path, null);
    },
    [closeTab, fail, followMain, queued, save],
  );

  /** Set by the merge view: keeps what is half resolved, also when the app closes. */
  const keepMerge = useRef<() => Promise<void>>(async () => {});
  const confirmDiscardAll = useCallback(async () => {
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
  }, [isDirty, saveAll]);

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
          problems.current = [];
          return opened;
        });
        setTabs([]);
        setDirty(new Set());
        setPdf(null);
        setSpot(null);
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
        if (main) {
          await openFile(main);
          if (loaded) void compile();
        }
      } catch (e) {
        fail(e);
      }
    },
    [compile, confirmDiscardAll, fail, openFile, queued, show],
  );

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
  }, [fail, makeState, queued, refreshDirty, refreshOutline, stateOf]);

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

  const showConflict = useCallback((path: string | null) => {
    setSideTab("git");
    setDiff(path === null ? null : { path });
  }, [setSideTab]);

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || vimWants(e)) return;
      if (matches(e, "commitBox") && projectRef.current) {
        setSideTab("git");
        git.setView("changes");
        setTimeout(() => document.querySelector<HTMLElement>(".commit textarea")?.focus());
      } else if (matches(e, "commit") && (e.target as Element).closest?.(".commit")) return; // Same keys as compiling.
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
  }, [closeTab, git.setView, pickProject, saveAllAndCompile, setSideTab, show, showInPdf]);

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
  // Three texts side by side need the room.
  const showPdf = pdfShown && !merging;
  const room = windowWidth - RAIL;
  const panes = fitPanes(sizes, room, showPdf);
  const columns = !showPdf
    ? `${RAIL}px ${panes.side}px minmax(0, 1fr)`
    : pdfSide === "left"
      ? `${RAIL}px ${panes.side}px ${panes.pdf}px minmax(0, 1fr)`
      : `${RAIL}px ${panes.side}px minmax(0, 1fr) ${panes.pdf}px`;

  return (
    <div className={"app pdf-" + (showPdf ? pdfSide : "hidden")} style={{ gridTemplateColumns: columns }}>
      <div className="rail">
        {project && (
          <div role="tablist" aria-label="Side panel" aria-orientation="vertical">
            <button role="tab" aria-label="Files" title="Files" aria-selected={sideTab === "files"} onClick={() => setSideTab("files")}>
              <Icon name="files" size={20} />
            </button>
            <button
              role="tab"
              aria-label={changed ? `Git, ${count(changed, "changed file")}` : "Git"}
              title="Git"
              aria-selected={sideTab === "git"}
              onClick={() => setSideTab("git")}
            >
              <Icon name="branch" size={20} />
              {changed > 0 && <span className="badge">{changed > 99 ? "99+" : changed}</span>}
            </button>
          </div>
        )}
        <span className="grow" />
        <button aria-label="Keyboard shortcuts" title={tip("Keyboard shortcuts", "shortcuts")} onClick={() => setPanel("shortcuts")}>
          <Icon name="keyboard" size={20} />
        </button>
        <button aria-label="Settings" title={tip("Settings", "settings")} onClick={() => setPanel("settings")}>
          <Icon name="settings" size={20} />
        </button>
      </div>
      <nav className="side" aria-label="Project files">
        <div className="bar">
          <strong className="grow">{project?.name ?? "Underleaf"}</strong>
          <button className="tool" aria-label="Open a folder" title={tip("Open a folder", "open")} onClick={pickProject}>
            <Icon name="folder" />
          </button>
        </div>
        {project && sideTab === "git" ? (
          <GitPanel git={git} shown={diff} onShow={(c) => void openDiff(c)} onCompile={() => void saveAllAndCompile()} />
        ) : (
          <>
            {project && (
              <FileTree
                key={project.root}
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
                onToggle={() => setShowOutline(!showOutline)}
                onJump={(line) => void jumpTo({ file: active, line })}
              />
            )}
          </>
        )}
      </nav>
      <main className="center">
        <div className="bar tab-bar">
          <div className="tabs">
            {tabs.map((p) => (
              <span key={p} className={"tab" + (p === active && !diff ? " active" : "")}>
                <button onClick={() => show(p)} title={p}>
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
                <button title={diff.path}>{merging ? "Merging" : "Changes in"} {diff.path.split("/").pop()}</button>
                <button className="tool" aria-label="Close changes" onClick={() => show(activeRef.current)}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            )}
          </div>
          {project && !merging && (
            <button
              className="tool"
              aria-label="PDF"
              aria-pressed={pdfShown}
              title={pdfShown ? "Hide the PDF" : "Show the PDF"}
              onClick={() => setPdfShown(!pdfShown)}
            >
              <Icon name="preview" />
            </button>
          )}
          {project &&
            (compiling ? (
              <button className="compile outlined" onClick={() => void api.cancelCompile()}>
                <Icon name="stop" size={12} /> Stop
              </button>
            ) : (
              <button className="compile primary" title={tip("Save and compile", "compile")} onClick={() => void saveAllAndCompile()}>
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
                  {(["compile", "commitBox", "settings", "shortcuts"] as const).map((id) => (
                    <div key={id}>
                      <dt>{SHORTCUTS[id].what}</dt>
                      <dd><kbd>{SHORTCUTS[id].keys[0]}</kbd></dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <>
                <h1>Underleaf</h1>
                <p>Open a folder containing your LaTeX files.</p>
                <button className="primary" onClick={pickProject}>Open folder</button>
              </>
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
      <Divider
        label="Resize file list"
        at={RAIL + panes.side}
        size={panes.side}
        min={MIN_SIDE}
        max={panes.maxSide}
        onMove={(x) => setSizes({ ...sizes, side: fitPanes({ ...sizes, side: x - RAIL }, room, showPdf).side })}
        onReset={() => setSizes({ ...sizes, side: DEFAULT_SIZES.side })}
      />
      {showPdf && (
        <Divider
          label="Resize PDF"
          at={pdfSide === "left" ? RAIL + panes.side + panes.pdf : windowWidth - panes.pdf}
          size={panes.pdf}
          min={panes.minPdf}
          max={panes.maxPdf}
          onMove={(x) => {
            const width = pdfSide === "left" ? x - RAIL - panes.side : windowWidth - x;
            const { pdf, rest } = fitPanes({ side: panes.side, pdf: width / panes.rest }, room, true);
            setSizes({ ...sizes, pdf: pdf / rest });
          }}
          onReset={() => setSizes({ ...sizes, pdf: DEFAULT_SIZES.pdf })}
        />
      )}
      {project && (
        <footer className="bar status">
          {git.status && (
            <button title="Show the Git panel" onClick={() => setSideTab("git")}>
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
          <button
            role="switch"
            aria-checked={live}
            className="switch"
            title="Save and compile shortly after you stop typing"
            onClick={toggleLive}
          >
            Live
          </button>
        </footer>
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
