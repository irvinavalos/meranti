import { useCallback, useEffect, useRef, useState } from "react";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { api, type CompileResult, type Diagnostic, type Engine, type Entry, type ProjectInfo, type Settings } from "./api";
import { Divider } from "./Divider";
import { createEditorState, docText } from "./editor/setup";
import { FileTree } from "./FileTree";
import { DEFAULT_SIZES, MIN_SIDE, fitPanes, isSizes } from "./layout";
import { PdfPane } from "./pdf/PdfPane";
import { isBoolean, isSide, usePref, type Side } from "./prefs";
import { ProblemsPanel } from "./ProblemsPanel";

interface Buffer {
  state: EditorState;
  /** Content last read from or written to disk. */
  saved: string;
}

export default function App() {
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [tree, setTree] = useState<Entry[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [dirty, setDirty] = useState<ReadonlySet<string>>(new Set());
  const [pdf, setPdf] = useState<{ path: string; data: ArrayBuffer } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [compiling, setCompiling] = useState(false);
  const [result, setResult] = useState<CompileResult | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [pdfSide, setPdfSide] = usePref<Side>("pdf.side", "right", isSide);
  const [pdfShown, setPdfShown] = usePref("pdf.shown", true, isBoolean);
  const [sizes, setSizes] = usePref("panes", DEFAULT_SIZES, isSizes);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const buffers = useRef(new Map<string, Buffer>());
  const activeRef = useRef<string | null>(null);
  const pdfPath = useRef<string | null>(null);
  pdfPath.current = pdf?.path ?? null;

  const fail = useCallback((e: unknown) => setMessage(String(e)), []);

  /** Latest state of a buffer; the visible one lives in the view. */
  const stateOf = useCallback((path: string): EditorState | undefined => {
    if (path === activeRef.current && view.current) return view.current.state;
    return buffers.current.get(path)?.state;
  }, []);

  const refreshDirty = useCallback(() => {
    const next = new Set<string>();
    for (const [path, buf] of buffers.current) {
      const state = stateOf(path);
      if (state && docText(state) !== buf.saved) next.add(path);
    }
    setDirty((prev) =>
      prev.size === next.size && [...next].every((p) => prev.has(p)) ? prev : next,
    );
  }, [stateOf]);

  const makeState = useCallback(
    (path: string, text: string) =>
      createEditorState(
        path,
        text,
        EditorView.updateListener.of((u) => u.docChanged && refreshDirty()),
      ),
    [refreshDirty],
  );

  const show = useCallback((path: string | null) => {
    const v = view.current;
    if (!v) return;
    const prev = activeRef.current && buffers.current.get(activeRef.current);
    if (prev) prev.state = v.state;
    activeRef.current = path;
    setActive(path);
    const next = path && buffers.current.get(path);
    if (next) {
      v.setState(next.state);
      v.focus();
    }
  }, []);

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
            const state = makeState(path, text);
            buffers.current.set(path, { state, saved: text });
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

  const save = useCallback(
    async (path: string): Promise<boolean> => {
      const buf = buffers.current.get(path);
      const state = stateOf(path);
      if (!buf || !state) return true;
      const text = docText(state);
      if (text === buf.saved) return true;
      try {
        let ok = await api.writeText(path, text, buf.saved);
        if (!ok) {
          const overwrite = await ask(
            `${path} was changed outside Underleaf since you opened it. Replace it with your version?`,
            { title: "File changed on disk", kind: "warning", okLabel: "Replace", cancelLabel: "Cancel" },
          );
          if (!overwrite) return false;
          ok = await api.writeText(path, text, null);
        }
        if (ok) buf.saved = text;
        refreshDirty();
        return ok;
      } catch (e) {
        fail(e);
        return false;
      }
    },
    [fail, refreshDirty, stateOf],
  );

  const buildId = useRef(0);
  const compile = useCallback(async () => {
    const id = ++buildId.current;
    setCompiling(true);
    try {
      const r = await api.compile();
      if (id !== buildId.current || r.cancelled) return;
      setResult(r);
      if (r.hint || r.diagnostics.some((d) => d.severity === "error")) setShowProblems(true);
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
  }, [fail]);

  const saveAllAndCompile = useCallback(async () => {
    for (const path of [...buffers.current.keys()]) if (!(await save(path))) return;
    await compile();
  }, [compile, save]);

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

  const jumpTo = useCallback(
    async (d: Diagnostic) => {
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

  const closeTab = useCallback(
    async (path: string) => {
      const buf = buffers.current.get(path);
      const state = stateOf(path);
      if (buf && state && docText(state) !== buf.saved) {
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
      setTabs((t) => t.filter((p) => p !== path));
      refreshDirty();
    },
    [refreshDirty, show, stateOf],
  );

  const confirmDiscardAll = useCallback(async () => {
    const unsaved = [...buffers.current].filter(([p, b]) => {
      const s = stateOf(p);
      return s && docText(s) !== b.saved;
    });
    if (unsaved.length === 0) return true;
    return ask(`These files have unsaved changes:\n${unsaved.map(([p]) => p).join("\n")}`, {
      title: "Unsaved changes",
      kind: "warning",
      okLabel: "Discard changes",
      cancelLabel: "Keep editing",
    });
  }, [stateOf]);

  const openProject = useCallback(
    async (path: string) => {
      try {
        if (!(await confirmDiscardAll())) return;
        const info = await api.openProject(path);
        show(null);
        buffers.current.clear();
        setTabs([]);
        setDirty(new Set());
        setPdf(null);
        setMessage(null);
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
    [compile, confirmDiscardAll, fail, openFile, show],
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
        const disk = await api.readText(path).catch(() => null);
        const state = stateOf(path);
        if (disk === null || !state || disk === buf.saved) continue;
        if (docText(state) !== buf.saved) continue; // Save will ask what to do.
        const next = makeState(path, disk);
        const anchor = Math.min(state.selection.main.head, next.doc.length);
        buf.state = next.update({ selection: { anchor } }).state;
        buf.saved = disk;
        if (path === activeRef.current) view.current?.setState(buf.state);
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
  }, [fail, makeState, refreshDirty, stateOf]);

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
    const un = api.onFilesChanged(() => void syncFromDisk());
    return () => void un.then((f) => f());
  }, [syncFromDisk]);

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
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "s" || key === "enter") void saveAllAndCompile();
      else if (key === "o") void pickProject();
      else if (key === "w" && activeRef.current) void closeTab(activeRef.current);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    // Capture phase: the editor binds Ctrl+Enter to "insert blank line".
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [closeTab, pickProject, saveAllAndCompile]);

  const errors = result?.diagnostics.filter((d) => d.severity === "error").length ?? 0;
  const warnings = result?.diagnostics.filter((d) => d.severity === "warning").length ?? 0;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const panes = fitPanes(sizes, windowWidth, pdfShown);
  const columns = !pdfShown
    ? `${panes.side}px minmax(0, 1fr)`
    : pdfSide === "left"
      ? `${panes.side}px ${panes.pdf}px minmax(0, 1fr)`
      : `${panes.side}px minmax(0, 1fr) ${panes.pdf}px`;

  return (
    <div className={"app pdf-" + (pdfShown ? pdfSide : "hidden")} style={{ gridTemplateColumns: columns }}>
      <nav className="side" aria-label="Project files">
        <div className="bar">
          <strong className="grow">{project?.name ?? "Underleaf"}</strong>
          <button onClick={pickProject}>Open…</button>
        </div>
        <FileTree entries={tree} active={active} dirty={dirty} onOpen={openFile} />
      </nav>
      <main className="center">
        <div className="bar tabs">
          {tabs.map((p) => (
            <span key={p} className={"tab" + (p === active ? " active" : "")}>
              <button onClick={() => show(p)} title={p}>
                {p.split("/").pop()}
                {dirty.has(p) && <span className="dot" title="Unsaved changes" />}
              </button>
              <button aria-label={`Close ${p}`} onClick={() => void closeTab(p)}>×</button>
            </span>
          ))}
        </div>
        {message && (
          <p className="notice error" role="alert">
            <span className="grow">{message}</span>
            <button onClick={() => setMessage(null)}>Dismiss</button>
          </p>
        )}
        <div className="editor" ref={host} hidden={!active} />
        {showProblems && result && (
          <ProblemsPanel result={result} onJump={(d) => void jumpTo(d)} onClose={() => setShowProblems(false)} />
        )}
        {!active && (
          <div className="empty">
            {project ? (
              <p>Choose a file on the left to start editing.</p>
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
      <PdfPane data={pdf?.data ?? null} hidden={!pdfShown} />
      <Divider
        label="Resize file list"
        at={panes.side}
        size={panes.side}
        min={MIN_SIDE}
        max={panes.maxSide}
        onMove={(x) => setSizes({ ...sizes, side: fitPanes({ ...sizes, side: x }, windowWidth, pdfShown).side })}
        onReset={() => setSizes({ ...sizes, side: DEFAULT_SIZES.side })}
      />
      {pdfShown && (
        <Divider
          label="Resize PDF"
          at={pdfSide === "left" ? panes.side + panes.pdf : windowWidth - panes.pdf}
          size={panes.pdf}
          min={panes.minPdf}
          max={panes.maxPdf}
          onMove={(x) => {
            const width = pdfSide === "left" ? x - panes.side : windowWidth - x;
            const { pdf, rest } = fitPanes({ side: panes.side, pdf: width / panes.rest }, windowWidth, true);
            setSizes({ ...sizes, pdf: pdf / rest });
          }}
          onReset={() => setSizes({ ...sizes, pdf: DEFAULT_SIZES.pdf })}
        />
      )}
      {project && (
        <footer className="bar status">
          {compiling ? (
            <button onClick={() => void api.cancelCompile()}>Stop</button>
          ) : (
            <button className="primary" title="Save and compile (Ctrl+S)" onClick={() => void saveAllAndCompile()}>
              Compile
            </button>
          )}
          <button className="grow left" disabled={!result} onClick={() => setShowProblems((s) => !s)}>
            {compiling
              ? "Compiling…"
              : result
                ? `${count(errors, "error")}, ${count(warnings, "warning")} · ${(result.millis / 1000).toFixed(1)} s`
                : ""}
          </button>
          <select
            aria-label="PDF position"
            value={pdfShown ? pdfSide : "hidden"}
            onChange={(e) => {
              const choice = e.target.value;
              if (isSide(choice)) setPdfSide(choice);
              setPdfShown(choice !== "hidden");
            }}
          >
            <option value="left">PDF on left</option>
            <option value="right">PDF on right</option>
            <option value="hidden">PDF hidden</option>
          </select>
          {settings && (
            <select
              aria-label="LaTeX engine"
              value={settings.engine}
              onChange={(e) => void changeSettings({ ...settings, engine: e.target.value as Engine })}
            >
              <option value="tectonic">Built-in engine</option>
              <option value="texlive">TeX Live</option>
            </select>
          )}
        </footer>
      )}
    </div>
  );
}
