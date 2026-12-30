import { useState, type FormEvent } from "react";
import { EditRemote, RemoteButtons } from "./Remote";
import { Branches } from "./Branches";
import { CommitBox } from "./CommitBox";
import { api, type FileStatus, type GitError } from "../api";
import type { Shown } from "./DiffView";
import { FileName, Letter } from "./FileName";
import { History } from "./History";
import { MergeBox, MergeFiles } from "./MergeBox";
import type { Git } from "./useGit";
import { Icon, Twisty } from "../Icon";

interface Props {
  git: Git;
  shown: Shown | null;
  onShow: (change: Shown) => void;
  /** Save and compile, to check a merge. */
  onCompile: () => void;
}

export function ErrorNote({ error, onClose }: { error: GitError; onClose: () => void }) {
  const [more, setMore] = useState(false);
  return (
    <div className="git-note error" role="alert">
      {error.message}
      {more && <pre>{error.detail}</pre>}
      <div>
        {error.detail && <button onClick={() => setMore(!more)}>{more ? "Hide details" : "Details"}</button>}
        <button onClick={onClose}>Dismiss</button>
      </div>
    </div>
  );
}

/** Hooks and other programs that came with the project; they run only if allowed. */
function Programs({ git }: { git: Git }) {
  const [more, setMore] = useState(false);
  const { programs, allowed } = git.status!;
  const allow = (yes: boolean) => void git.run("Saving", () => api.gitAllowPrograms(yes));
  return (
    <div className="git-note">
      {allowed ? "This project's own git programs may run." : "This project's own git programs are switched off."}
      {more && (
        <>
          <pre>{programs.join("\n")}</pre>
          Git would start these by itself. Allow them only if you trust where the project came from.
        </>
      )}
      <div>
        <button onClick={() => setMore(!more)}>{more ? "Hide" : "Show"}</button>
        <button onClick={() => allow(!allowed)}>{allowed ? "Switch off" : "Allow"}</button>
      </div>
    </div>
  );
}

const STOPPABLE = ["Committing", "Fetching", "Pulling", "Pushing", "Finishing"];

const pathsOf = (f: FileStatus) => (f.from ? [f.path, f.from] : [f.path]);

/** Ticked files go into the next commit; half-ticked ones with only part of their changes. */
function Tick({ files, label, git }: { files: FileStatus[]; label: string; git: Git }) {
  const all = files.length > 0 && files.every((f) => f.staged && !f.unstaged);
  const some = files.some((f) => f.staged);
  const toggle = () => {
    const paths = files.flatMap(pathsOf);
    void git.run("Staging", () => (all ? api.gitUnstage(paths) : api.gitStage(paths)));
  };
  return (
    <input
      type="checkbox"
      aria-label={label}
      title={label}
      checked={all}
      disabled={files.length === 0 || git.busy !== null}
      ref={(el) => {
        if (el) el.indeterminate = some && !all;
      }}
      onChange={toggle}
    />
  );
}

interface FileProps {
  file: FileStatus;
  git: Git;
  active: boolean;
  /** Finishing the merge commits this file, so there is nothing to choose. */
  merged: boolean;
  onOpen: () => void;
}

function ChangedFile({ file, git, active, merged, onOpen }: FileProps) {
  const kind = file.conflict ? "conflict" : (file.staged ?? file.unstaged ?? "modified");
  return (
    <li className="row-line">
      {file.conflict || merged ? <span className="no-tick" title="Part of the merge" /> : <Tick files={[file]} label={`Include ${file.path} in the commit`} git={git} />}
      <button
        className={"row" + (active ? " active" : "")}
        title={file.from ? `${file.from} → ${file.path}` : file.path}
        onClick={onOpen}
      >
        <FileName path={file.path} />
        <Letter kind={kind} />
      </button>
      {!file.conflict && !merged && (
        <button className="tool discard" aria-label={`Discard the changes to ${file.path}`} title="Discard the changes" disabled={git.busy !== null} onClick={() => void git.discard(file)}>
          <Icon name="undo" size={14} />
        </button>
      )}
    </li>
  );
}

export function GitPanel({ git, shown, onShow, onCompile }: Props) {
  const { status, error, view, setView } = git;
  const showBranches = view === "branches";
  const showHistory = view === "history";
  const [editRemote, setEditRemote] = useState(false);
  const init = (e: FormEvent) => {
    e.preventDefault();
    void git.run("Starting", api.gitInit);
  };
  const errorNote = error && <ErrorNote key={error.message} error={error} onClose={() => git.setError(null)} />;
  if (!status) {
    return (
      <div className="git">
        {errorNote}
        {status === null && (
          <form className="git-note" onSubmit={init}>
            This project has no history yet. Git keeps every version you commit, on this computer.
            <div>
              <button className="primary" disabled={git.busy !== null}>Start using git</button>
            </div>
          </form>
        )}
      </div>
    );
  }
  const { merge } = status;
  const listed = status.files.filter((f) => !f.conflict && !merge?.resolved.includes(f.path));
  const tickable = listed.filter((f) => !merge?.touched.includes(f.path));
  const isShown = (path: string) => !shown?.commit && path === shown?.path;
  return (
    <div className="git">
      <div className="bar">
        <button
          className="grow left"
          title="Current branch. Click to switch or start another."
          aria-expanded={showBranches}
          onClick={() => setView(showBranches ? "changes" : "branches")}
        >
          <Twisty open={showBranches} /> {status.branch ?? `No branch (at ${status.head})`}
        </button>
        <RemoteButtons git={git} status={status} onEditRemote={() => setEditRemote(true)} />
      </div>
      {git.busy ? (
        <div className="git-note bar" role="status">
          <span className="grow">{git.busy}…</span>
          {STOPPABLE.includes(git.busy) && <button onClick={() => void api.gitStop()}>Stop</button>}
        </div>
      ) : (
        git.note && <div className="git-note bar where" role="status">{git.note}</div>
      )}
      {errorNote}
      {editRemote && <EditRemote git={git} onDone={() => setEditRemote(false)} />}
      {status.programs.length > 0 && <Programs git={git} />}
      {showBranches ? (
        <>
          <Branches git={git} onDone={() => setView("changes")} />
          {status.remote && (
            <button className="row panel-foot" onClick={() => setEditRemote(true)}>
              Change the online address…
            </button>
          )}
        </>
      ) : (
        <>
          <div className="row-line all">
            {!showHistory && <Tick files={tickable} label="Include all changes in the commit" git={git} />}
            <span className="grow views">
              <button aria-pressed={!showHistory} onClick={() => setView("changes")}>Changes</button>
              <button aria-pressed={showHistory} onClick={() => setView("history")}>History</button>
            </span>
          </div>
          {showHistory ? (
            <History git={git} shown={shown} onShow={onShow} />
          ) : (
            <>
              <div className="changes">
                {merge && <MergeFiles git={git} status={status} merge={merge} more={listed.length > 0} isShown={isShown} onShow={onShow} />}
                <ul aria-label="Changed files">
                  {listed.map((f) => (
                    <ChangedFile
                      key={f.path}
                      file={f}
                      git={git}
                      active={isShown(f.path)}
                      merged={!!merge?.touched.includes(f.path)}
                      onOpen={() => onShow({ path: f.path })}
                    />
                  ))}
                  {status.files.length === 0 && !merge && <li className="hint where">No changes since the last commit.</li>}
                </ul>
              </div>
              {merge ? <MergeBox git={git} status={status} merge={merge} onCompile={onCompile} /> : <CommitBox git={git} status={status} />}
            </>
          )}
        </>
      )}
    </div>
  );
}
