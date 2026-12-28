import { useState } from "react";
import { api, type FileStatus, type GitError } from "../api";
import type { Git } from "./useGit";

interface Props {
  git: Git;
  active: string | null;
  onOpen: (path: string) => void;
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
      {allowed
        ? "This project's own git programs are allowed to run."
        : "This project has its own programs for git to run. They are switched off. Allow them only if you trust where the project came from."}
      {more && <pre>{programs.join("\n")}</pre>}
      <div>
        <button onClick={() => setMore(!more)}>{more ? "Hide" : "Show"}</button>
        <button onClick={() => allow(!allowed)}>{allowed ? "Switch off" : "Allow"}</button>
      </div>
    </div>
  );
}

const LETTERS = { added: "A", modified: "M", deleted: "D", renamed: "R" } as const;

function ChangedFile({ file, active, onOpen }: { file: FileStatus; active: boolean; onOpen: () => void }) {
  const kind = file.conflict ? "conflict" : (file.staged ?? file.unstaged ?? "modified");
  const slash = file.path.lastIndexOf("/") + 1;
  return (
    <li className="row-line">
      <button
        className={"row" + (active ? " active" : "")}
        title={file.from ? `${file.from} → ${file.path}` : file.path}
        onClick={onOpen}
      >
        <span className="grow">
          {file.path.slice(slash)} <span className="where">{file.path.slice(0, slash)}</span>
        </span>
        <span className={"letter " + kind} title={kind} aria-label={kind}>
          {kind === "conflict" ? "!" : LETTERS[kind]}
        </span>
      </button>
    </li>
  );
}

export function GitPanel({ git, active, onOpen }: Props) {
  const { status, error } = git;
  const errorNote = error && <ErrorNote key={error.message} error={error} onClose={() => git.setError(null)} />;
  if (!status) {
    return (
      <div className="git">
        {errorNote}
        {status === null && <p className="git-note">This project isn't in a git repository.</p>}
      </div>
    );
  }
  return (
    <div className="git">
      <div className="bar">
        <span className="grow" title="Current branch">
          {status.branch ?? `No branch (at ${status.head})`}
        </span>
      </div>
      {errorNote}
      {status.programs.length > 0 && <Programs git={git} />}
      {status.unfinished && (
        <p className="git-note">
          A {status.unfinished} was started outside Underleaf. Finish or abort it with git in a terminal; Underleaf can't
          resolve conflicts yet.
        </p>
      )}
      <ul className="changes" aria-label="Changed files">
        {status.files.map((f) => (
          <ChangedFile key={f.path} file={f} active={f.path === active} onOpen={() => onOpen(f.path)} />
        ))}
        {status.files.length === 0 && <li className="hint where">No changes since the last commit.</li>}
      </ul>
    </div>
  );
}
