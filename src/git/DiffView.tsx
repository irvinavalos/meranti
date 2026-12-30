import { useEffect, useRef, useState } from "react";
import { goToNextChunk, goToPreviousChunk, type Chunk } from "@codemirror/merge";
import { EditorView } from "@codemirror/view";
import { api, type DiffSource, type FileDiff } from "../api";
import { diffState, plainState } from "./diffState";
import { withChange, withoutChange } from "./hunks";
import type { Git } from "./useGit";
import { matches, tip } from "../shortcuts";
import { Icon } from "../Icon";

/** A file with changes: those since the last commit, or those a commit made. */
export interface Shown {
  path: string;
  commit?: { id: string; subject: string; from: string | null };
}

type Side = "unstaged" | "staged" | "commit";

interface Props {
  shown: Shown;
  git: Git;
  onEdit: () => void;
}

const same = (a: FileDiff | null, b: FileDiff | null) =>
  a === b || (!!a && !!b && a.old === b.old && a.new === b.new && a.binary === b.binary);

export function DiffView({ shown: { path, commit }, git, onEdit }: Props) {
  const file = git.status?.files.find((f) => f.path === path);
  const [wanted, setWanted] = useState<"unstaged" | "staged">("unstaged");
  const side: Side = commit ? "commit" : file?.staged && file.unstaged ? wanted : file?.staged ? "staged" : "unstaged";
  const from = commit ? commit.from : (side === "staged" && file?.from) || null;
  // A commit never changes; the working files do, and `file` is a new object after every status read.
  const reread = commit ? null : file;
  const id = commit?.id;
  /** Null while loading. Keeps its side, which may differ from `side` until the other one is read. */
  const [loaded, setLoaded] = useState<{ diff: FileDiff | null; side: Side } | null>(null);
  const diff = loaded?.diff;
  const [error, setError] = useState<string | null>(null);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);

  useEffect(() => {
    let current = true;
    if (!id && !reread) return setLoaded({ diff: null, side });
    const source: DiffSource = id ? { kind: "commit", id } : { kind: side === "staged" ? "staged" : "unstaged" };
    api.gitDiff(source, path, from).then(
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
  }, [from, id, path, reread, side]);

  useEffect(() => {
    const v = new EditorView({ parent: host.current! });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  const drawn = useRef<Side | null>(null);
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
    const top = drawn.current === side ? v.scrollDOM.scrollTop : 0;
    drawn.current = side;
    v.setState(
      diff.old !== null && diff.new !== null
        ? diffState(path, diff.old, diff.new, side === "commit" ? null : {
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
    const back = matches(e, "previousChange");
    if (!back && !matches(e, "nextChange")) return;
    e.preventDefault();
    jump(back ? goToPreviousChunk : goToNextChunk);
  };

  const comparable = hasText && diff.old !== null && diff.new !== null;
  const note =
    error ??
    ((!commit && !file) || diff === null
      ? from
        ? `Renamed from ${from}. The text is the same.`
        : "No changes in the text."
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
        {commit ? (
          <span className="where grow" title={commit.subject}>In {commit.id.slice(0, 7)}: {commit.subject}</span>
        ) : file?.staged && file.unstaged ? (
          <>
            <button aria-pressed={side === "unstaged"} onClick={() => setWanted("unstaged")}>Not in next commit</button>
            <button aria-pressed={side === "staged"} onClick={() => setWanted("staged")}>In next commit</button>
          </>
        ) : (
          <span className="where">{file && (side === "staged" ? "In next commit" : "Not in next commit")}</span>
        )}
        {!commit && <span className="grow" />}
        {comparable && (
          <>
            <button className="tool" aria-label="Previous change" title={tip("Previous change", "previousChange")} onClick={() => jump(goToPreviousChunk)}><Icon name="up" size={14} /></button>
            <button className="tool" aria-label="Next change" title={tip("Next change", "nextChange")} onClick={() => jump(goToNextChunk)}><Icon name="down" size={14} /></button>
          </>
        )}
        {!commit && file && !file.conflict && !git.status?.merge && <button disabled={git.busy !== null} onClick={() => void git.discard(file)}>Discard changes</button>}
        {!commit && diff?.new != null && <button onClick={onEdit}>Edit file</button>}
      </div>
      {note && <p className="hint">{note}</p>}
      <div className="diff-text" ref={host} hidden={!hasText} />
    </section>
  );
}
