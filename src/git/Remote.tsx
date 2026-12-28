import { useState, type FormEvent } from "react";
import { api, type GitStatus } from "../api";
import type { Git } from "./useGit";
import { Icon } from "../Icon";

interface ButtonProps {
  git: Git;
  status: GitStatus;
  onEditRemote: () => void;
}

/** Fetch, pull and push, with the number of commits waiting each way. */
export function RemoteButtons({ git, status, onEditRemote }: ButtonProps) {
  const busy = git.busy !== null;
  const merging = status.merge !== null;
  const plural = (n: number) => `${n} commit${n === 1 ? "" : "s"}`;
  if (!status.remote) {
    return (
      <button disabled={busy || !status.head} title="Connect this project to an online repository" onClick={onEditRemote}>
        Share…
      </button>
    );
  }
  return (
    <>
      <button
        aria-label="Fetch"
        title="Fetch: look for new commits on the remote"
        disabled={busy}
        onClick={() => void git.run("Fetching", api.gitFetch)}
      >
        <Icon name="fetch" size={14} />
      </button>
      <button
        aria-label="Pull"
        title={status.behind ? `Pull ${plural(status.behind)} from ${status.upstream}` : "Pull: get new commits from the remote"}
        disabled={busy || merging || status.ahead === null}
        onClick={() => void git.pull()}
      >
        <Icon name="down" size={14} />{status.behind || ""}
      </button>
      <button
        aria-label="Push"
        title={status.ahead ? `Push ${plural(status.ahead)} to ${status.upstream}` : "Push: send your commits to the remote"}
        disabled={busy || merging || !status.branch || !status.head}
        onClick={() => void git.push()}
      >
        <Icon name="up" size={14} />{status.ahead || ""}
      </button>
    </>
  );
}

export function EditRemote({ git, onDone }: { git: Git; onDone: () => void }) {
  const [url, setUrl] = useState("");
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await git.run("Connecting", () => api.gitSetRemote(url))) {
      onDone();
      await git.push();
    }
  };
  return (
    <form className="git-note" onSubmit={add}>
      Make an empty repository online, for example on GitHub, and paste its address here.
      <input
        autoFocus
        aria-label="Address of the online repository"
        placeholder="git@github.com:you/thesis.git"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <div>
        <button className="primary" disabled={!url.trim() || git.busy !== null}>Connect and push</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
