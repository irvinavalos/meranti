import { ask } from "@tauri-apps/plugin-dialog";
import { api, type GitStatus, type Merge } from "../api";
import { useIdentity } from "./CommitBox";
import type { Shown } from "./DiffView";
import { FileName, Letter } from "./FileName";
import type { Git } from "./useGit";
import { matches } from "../shortcuts";

interface Props {
  git: Git;
  status: GitStatus;
  merge: Merge;
}

interface FilesProps extends Props {
  /** Whether a list of other files follows. */
  more: boolean;
  isShown: (path: string) => boolean;
  onShow: (change: Shown) => void;
}

/** Files that are or were in conflict. */
export function MergeFiles({ git, status, merge, more, isShown, onShow }: FilesProps) {
  const conflicts = status.files.filter((f) => f.conflict).map((f) => f.path);
  const reopen = async (path: string) => {
    if (await git.run("Opening", () => api.gitMergeReopen(path))) onShow({ path });
  };
  if (conflicts.length + merge.resolved.length === 0) return null;
  return (
    <>
      <h3>Conflicts</h3>
      <ul aria-label="Files with conflicts">
        {conflicts.map((path) => (
          <li key={path} className="row-line">
            <span className="no-tick" />
            <button className={"row" + (isShown(path) ? " active" : "")} title={`Resolve ${path}`} onClick={() => onShow({ path })}>
              <FileName path={path} />
              <Letter kind="conflict" />
            </button>
          </li>
        ))}
        {merge.resolved.map((path) => (
          <li key={path} className="row-line">
            <span className="no-tick" />
            <button
              className={"row" + (isShown(path) ? " active" : "")}
              title={`${path} is resolved. Click to change your choices.`}
              disabled={git.busy !== null}
              onClick={() => void reopen(path)}
            >
              <FileName path={path} />
              <Letter kind="resolved" />
            </button>
          </li>
        ))}
      </ul>
      {more && <h3>Other changes</h3>}
    </>
  );
}

/** What is going on, and the way out in both directions. Takes the place of the commit box. */
export function MergeBox({ git, status, merge, onCompile }: Props & { onCompile: () => void }) {
  const identity = useIdentity(status);
  const left = status.files.filter((f) => f.conflict).length + merge.outside;
  const isMerge = merge.kind === "merge";
  const message = git.mergeDraft ?? merge.message;
  const ready = git.busy === null && left === 0 && identity.ready && (!isMerge || message.trim() !== "");

  const finish = async () => {
    if (!ready) return;
    const done = await git.run(
      "Finishing",
      async () => {
        await identity.save();
        return api.gitMergeFinish(message);
      },
      true,
    );
    if (done) git.setMergeDraft(null);
  };
  const abort = async () => {
    const others =
      merge.kind !== "files"
        ? ""
        : merge.theirs.startsWith("stash ")
          ? " The stash is kept."
          : " The other version of these files is lost.";
    const sure = await ask(
      `The files it changed go back to how they were before, and what you resolved is lost. Your other changes stay.${others}`,
      { title: `Abort the ${merge.kind === "files" ? "merge" : merge.kind}?`, kind: "warning", okLabel: "Abort", cancelLabel: "Keep going" },
    );
    if (sure && (await git.run("Aborting", api.gitMergeAbort, true))) git.setMergeDraft(null);
  };

  if (merge.kind === "am") return <p className="git-note">Patches are being applied. Finish or abort that with git in a terminal.</p>;
  return (
    <form
      className="commit"
      onSubmit={(e) => {
        e.preventDefault();
        void finish();
      }}
    >
      <p>{merge.title}</p>
      <p className="where" role="status">
        {left > 0
          ? `${left} file${left === 1 ? "" : "s"} with conflicts left.`
          : "No conflicts left. Compile to check the result before you go on."}
        {merge.outside > 0 && ` ${merge.outside} outside this folder: open the folder of the whole repository to resolve them.`}
      </p>
      {left === 0 && identity.fields}
      {left === 0 && isMerge && (
        <textarea
          aria-label="Message of the merge commit"
          value={message}
          readOnly={git.busy === "Finishing"}
          onChange={(e) => git.setMergeDraft(e.target.value)}
          onKeyDown={(e) => {
            if (!matches(e, "commit")) return;
            e.preventDefault();
            void finish();
          }}
        />
      )}
      <div className="actions">
        {merge.kind !== "files" && left === 0 && (
          <>
            <button className="primary" disabled={!ready}>{isMerge ? "Commit merge" : "Continue"}</button>
            <button type="button" onClick={onCompile}>Compile</button>
          </>
        )}
        <button type="button" disabled={git.busy !== null} onClick={() => void abort()}>Abort…</button>
      </div>
    </form>
  );
}
