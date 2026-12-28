import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import { api, type Merge, type MergeFile, type Resolution, type Version } from "../api";
import { diffState, plainState } from "../git/diffState";
import { asError, type Git } from "../git/useGit";
import { segments, versions, type Versions } from "./chunks";
import { MergePanes } from "./panes";
import { begin, fromDraft, openConflicts, resultText, toDraft } from "./result";
import { matches, tip } from "../shortcuts";
import { Icon } from "../Icon";

const DRAFT_DELAY = 300;

interface Props {
  path: string;
  merge: Merge;
  git: Git;
  /** Set to a function that saves what is half resolved. */
  keep: RefObject<() => Promise<void>>;
}

/** Resolve one file in conflict. */
export function MergeView({ path, merge, git, keep }: Props) {
  const [file, setFile] = useState<MergeFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The user chose to merge here although the file was edited elsewhere. */
  const [here, setHere] = useState(false);
  const [reading, setReading] = useState(0);

  useEffect(() => {
    let current = true;
    setHere(false);
    api.gitMergeOpen(path).then(
      (f) => current && setFile(f),
      (e) => current && setError(asError(e).message),
    );
    return () => {
      current = false;
    };
  }, [path, reading]);

  const resolve = useCallback(
    (how: Resolution) =>
      git.run(
        "Resolving",
        async () => {
          await keep.current();
          if (await api.gitMergeResolve(path, file!, how)) return "resolved";
          setReading((n) => n + 1);
          throw "The file was changed outside this view, so nothing was replaced. Look at it again.";
        },
        true,
      ),
    [file, git.run, keep, path],
  );

  const busy = git.busy !== null;
  return (
    <section className="merge" aria-label={`Merging ${path}`}>
      {error ? (
        <p className="hint" role="alert">{error}</p>
      ) : !file ? null : file.edited && !here ? (
        <div className="hint">
          <p>{path} was edited outside this view since the merge started.</p>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => void resolve({ kind: "disk" })}>Use the file as it is</button>
            <button disabled={busy} title="Replaces those edits once you use the result" onClick={() => setHere(true)}>
              Merge here instead
            </button>
          </div>
        </div>
      ) : file.whole ? (
        <WholeFile path={path} file={file} merge={merge} busy={busy} onChoose={resolve} />
      ) : (
        <Text key={reading} path={path} file={file} merge={merge} busy={busy} keep={keep} onUse={resolve} onError={git.setError} />
      )}
    </section>
  );
}

interface TextProps {
  path: string;
  file: MergeFile;
  merge: Merge;
  busy: boolean;
  keep: Props["keep"];
  onUse: (how: Resolution) => void;
  onError: Git["setError"];
}

function Text({ path, file, merge, busy, keep, onUse, onError }: TextProps) {
  const host = useRef<HTMLDivElement>(null);
  const panes = useRef<MergePanes | null>(null);
  const v = useRef<Versions>(null!);
  const [open, setOpen] = useState(0);
  const [conflicts, setConflicts] = useState(0);
  const { yours, theirs } = merge;

  useEffect(() => {
    v.current = versions(file.base?.text ?? "", file.yours!.text!, file.theirs!.text!);
    const start = (file.draft && fromDraft(file.draft, v.current)) || begin(v.current, segments(v.current));
    let timer = 0;
    let unsaved = false;
    const save = async () => {
      clearTimeout(timer);
      if (!unsaved) return;
      unsaved = false;
      await api.gitMergeDraft(file.key, file.disk, toDraft(p.result.state)).catch((e) => onError(asError(e)));
    };
    const p = new MergePanes(host.current!, path, v.current, start, { yours, theirs }, () => {
      setOpen(openConflicts(p.progress).length);
      unsaved = true;
      clearTimeout(timer);
      timer = window.setTimeout(() => void save(), DRAFT_DELAY);
    });
    panes.current = p;
    keep.current = save;
    setOpen(openConflicts(p.progress).length);
    setConflicts(p.progress.segments.filter((s) => s.kind === "conflict").length);
    const ready = window.setTimeout(() => p.jump(1, true), 100);
    return () => {
      clearTimeout(ready);
      void save();
      keep.current = async () => {};
      panes.current = null;
      p.destroy();
    };
  }, [file, keep, onError, path, theirs, yours]);

  const onKey = (e: React.KeyboardEvent) => {
    const back = matches(e, "previousChange");
    if (!back && !matches(e, "nextChange")) return;
    e.preventDefault();
    panes.current?.jump(back ? -1 : 1);
  };
  return (
    <div className="merge-text" onKeyDown={onKey}>
      <div className="bar">
        <span className="grow" role="status">
          {open > 0
            ? `${open} of ${conflicts} conflict${conflicts === 1 ? "" : "s"} left`
            : conflicts > 0
              ? "No conflicts left in this file"
              : "All changes could be combined"}
        </span>
        <button className="tool" aria-label="Previous conflict" title={tip("Previous conflict", "previousChange")} disabled={open === 0} onClick={() => panes.current?.jump(-1)}><Icon name="up" size={14} /></button>
        <button className="tool" aria-label="Next conflict" title={tip("Next conflict", "nextChange")} disabled={open === 0} onClick={() => panes.current?.jump(1)}><Icon name="down" size={14} /></button>
        <button
          className="primary"
          disabled={open > 0 || busy}
          title={open > 0 ? "Decide every conflict first" : "Save the result and mark this file as resolved"}
          onClick={() => onUse({ kind: "text", text: resultText(panes.current!.result.state, v.current) })}
        >
          Use result
        </button>
      </div>
      <div className="merge-names">
        <span className="grow" title={yours}>Yours <span className="where">{yours}</span></span>
        <span className="grow">Result</span>
        <span className="grow" title={theirs}>Theirs <span className="where">{theirs}</span></span>
      </div>
      <div className="merge-panes" ref={host} />
    </div>
  );
}

interface WholeProps {
  path: string;
  file: MergeFile;
  merge: Merge;
  busy: boolean;
  onChoose: (how: Resolution) => void;
}

/** For files that can't be combined: not text, or deleted on one side. */
function WholeFile({ path, file, merge, busy, onChoose }: WholeProps) {
  const { base, yours, theirs } = file;
  if (!yours && !theirs) {
    return (
      <div className="hint">
        <p>{path} was renamed or deleted on both sides, so it is no longer needed under this name.</p>
        <button className="primary" disabled={busy} onClick={() => onChoose({ kind: "yours" })}>Delete the file</button>
      </div>
    );
  }
  const side = (kind: "yours" | "theirs", version: Version | null, name: string) => (
    <div className="merge-side">
      <div className="bar">
        <span className="grow" title={name}>{kind === "yours" ? "Yours" : "Theirs"} <span className="where">{name}</span></span>
        <button className="primary" disabled={busy} onClick={() => onChoose({ kind })}>
          {version ? `Use ${kind}` : base ? "Delete the file" : "Leave it out"}
        </button>
      </div>
      {!version ? (
        <p className="hint">{base ? "This side deleted the file." : "This side doesn't have the file under this name."}</p>
      ) : version.text === null ? (
        <p className="hint">This isn't a text file, so it can't be shown.</p>
      ) : (
        <Preview path={path} base={base?.text ?? null} text={version.text} />
      )}
    </div>
  );
  return (
    <>
      <p className="hint">These versions of {path} can't be combined. Choose one of them.</p>
      <div className="merge-whole">
        {side("yours", yours, merge.yours)}
        {side("theirs", theirs, merge.theirs)}
      </div>
    </>
  );
}

/** One side's text, with its changes marked if there is something to compare with. */
function Preview({ path, base, text }: { path: string; base: string | null; text: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const state = base === null ? plainState(path, text) : diffState(path, base, text, null);
    const view = new EditorView({ state, parent: host.current! });
    return () => view.destroy();
  }, [base, path, text]);
  return <div className="diff-text" ref={host} />;
}
