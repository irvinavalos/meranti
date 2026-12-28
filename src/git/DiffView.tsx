import { useEffect, useRef, useState } from "react";
import { goToNextChunk, goToPreviousChunk, type Chunk } from "@codemirror/merge";
import { EditorView } from "@codemirror/view";
import { api, type FileDiff } from "../api";
import { diffState, plainState } from "./diffState";
import { withChange, withoutChange } from "./hunks";
import type { Git } from "./useGit";

interface Props {
  path: string;
  git: Git;
  onEdit: () => void;
}

const same = (a: FileDiff | null, b: FileDiff | null) =>
  a === b || (!!a && !!b && a.old === b.old && a.new === b.new && a.binary === b.binary);

/** What changed in one file since the last commit. */
export function DiffView({ path, git, onEdit }: Props) {
  const file = git.status?.files.find((f) => f.path === path);
  const [wanted, setWanted] = useState<"unstaged" | "staged">("unstaged");
  const side = file?.staged && file.unstaged ? wanted : file?.staged ? "staged" : "unstaged";
  const from = (side === "staged" && file?.from) || null;
  /** Null while loading. Keeps its side, which may differ from `side` until the other one is read. */
  const [loaded, setLoaded] = useState<{ diff: FileDiff | null; side: "unstaged" | "staged" } | null>(null);
  const diff = loaded?.diff;
  const [error, setError] = useState<string | null>(null);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);

  useEffect(() => {
    let current = true;
    if (!file) return setLoaded({ diff: null, side });
    api.gitDiff({ kind: side }, path, from).then(
      (next) => {
        if (!current) return;
        setError(null);
        // Status is read often; only a real change may redraw the text.
        setLoaded((prev) => (prev?.side === side && same(prev.diff, next) ? prev : { diff: next, side }));
      },
      (e) => current && setError(e?.message ?? String(e)),
    );
    return () => {
      current = false;
    };
    // `file` is a new object after every status read, when the text may have changed too.
  }, [file, from, path, side]);

  useEffect(() => {
    const v = new EditorView({ parent: host.current! });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  const tick = useRef<(chunk: Chunk) => void>(() => {});
  tick.current = (chunk) => {
    if (diff?.old == null || diff.new == null) return;
    const { old, new: now } = diff;
    const { side } = loaded!;
    // What is staged is the new side of one comparison and the old side of the other.
    const [staged, next] =
      side === "staged" ? [now, withoutChange(old, now, chunk)] : [old, withChange(old, now, chunk)];
    void git.run("Staging", async () => {
      if (!(await api.gitStageText(path, staged, next))) throw "The staged changes were different by now. Try again.";
    });
  };

  const hasText = !!diff && !diff.binary;
  useEffect(() => {
    const v = view.current;
    if (!v || !loaded?.diff || loaded.diff.binary) return;
    const { diff, side } = loaded;
    const top = v.scrollDOM.scrollTop;
    v.setState(
      diff.old !== null && diff.new !== null
        ? diffState(path, diff.old, diff.new, {
            checked: side === "staged",
            label: side === "staged" ? "Leave this change out of the commit" : "Include this change in the commit",
            onTick: (chunk) => tick.current(chunk),
          })
        : plainState(path, diff.new ?? diff.old ?? ""),
    );
    v.scrollDOM.scrollTop = top;
  }, [loaded, path]);

  const jump = (to: typeof goToNextChunk) => {
    const v = view.current;
    if (!v) return;
    to(v);
    v.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "F7") return;
    e.preventDefault();
    jump(e.shiftKey ? goToPreviousChunk : goToNextChunk);
  };

  const comparable = hasText && diff.old !== null && diff.new !== null;
  const note =
    error ??
    (!file || diff === null
      ? "No changes in the text."
      : diff?.binary
        ? "This isn't a text file, so its changes can't be shown."
        : hasText && diff.old === null
          ? "New file."
          : hasText && diff.new === null
            ? "This file was deleted. Its last version:"
            : null);

  return (
    <section className="diff" aria-label={`Changes in ${path}`} onKeyDown={onKey}>
      <div className="bar">
        {file?.staged && file.unstaged ? (
          <>
            <button aria-pressed={side === "unstaged"} onClick={() => setWanted("unstaged")}>Not in next commit</button>
            <button aria-pressed={side === "staged"} onClick={() => setWanted("staged")}>In next commit</button>
          </>
        ) : (
          <span className="where">{side === "staged" ? "In next commit" : "Not in next commit"}</span>
        )}
        <span className="grow" />
        {comparable && (
          <>
            <button aria-label="Previous change" title="Previous change (Shift+F7)" onClick={() => jump(goToPreviousChunk)}>↑</button>
            <button aria-label="Next change" title="Next change (F7)" onClick={() => jump(goToNextChunk)}>↓</button>
          </>
        )}
        {diff?.new != null && <button onClick={onEdit}>Edit file</button>}
      </div>
      {note && <p className="hint">{note}</p>}
      <div className="diff-text" ref={host} hidden={!hasText} />
    </section>
  );
}
