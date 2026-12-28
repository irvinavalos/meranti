import { useEffect, useState, type FormEvent } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { api, type Branch } from "../api";
import { asError, type Git } from "./useGit";
import { Icon } from "../Icon";

export function Branches({ git, onDone }: { git: Git; onDone: () => void }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [name, setName] = useState("");
  const { setError, status } = git;

  useEffect(() => {
    // Read again after every action, along with the status.
    api.gitBranches().then(setBranches, (e) => setError(asError(e)));
  }, [setError, status]);

  const go = async (label: string, job: () => Promise<void>) => {
    if (await git.run(label, job, true)) onDone();
  };
  const create = (e: FormEvent) => {
    e.preventDefault();
    void go("Starting branch", () => api.gitCreateBranch(name));
  };
  const remove = async (b: Branch) => {
    const sure = await ask(`Delete the branch ${b.name}? Its commits stay in the branches that also have them.`, {
      title: "Delete branch",
      okLabel: "Delete branch",
      cancelLabel: "Keep",
    });
    if (sure) await git.run("Deleting", () => api.gitDeleteBranch(b.name));
  };

  const here = branches.filter((b) => !b.remote);
  const elsewhere = branches.filter((b) => b.remote);
  const row = (b: Branch) => (
    <li key={`${b.remote ?? ""}/${b.name}`} className="row-line">
      <button
        className={"row" + (b.current ? " active" : "")}
        aria-current={b.current}
        disabled={b.current || git.busy !== null}
        title={b.current ? "Current branch" : `Switch to ${b.name}`}
        onClick={() => void go("Switching", () => api.gitSwitch(b.name, b.remote))}
      >
        <span className="grow">{b.name}</span>
        {b.remote && <span className="where">{b.remote}</span>}
      </button>
      {!b.current && status?.branch && (
        <button
          title={`Merge ${b.name} into ${status.branch}`}
          disabled={git.busy !== null || status.merge !== null}
          onClick={() => void git.mergeBranch(b.name, b.remote).then((ok) => ok && onDone())}
        >
          Merge
        </button>
      )}
      {!b.current && !b.remote && (
        <button aria-label={`Delete ${b.name}`} title="Delete branch" disabled={git.busy !== null} onClick={() => void remove(b)}>
          <Icon name="close" size={12} />
        </button>
      )}
    </li>
  );

  return (
    <div className="branches">
      <form onSubmit={create}>
        <input
          aria-label="Name of a new branch"
          placeholder="New branch"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary" disabled={!name.trim() || git.busy !== null}>Start</button>
      </form>
      <ul aria-label="Branches here">{here.map(row)}</ul>
      {elsewhere.length > 0 && (
        <>
          <h3>Only on the remote</h3>
          <ul aria-label="Branches on a remote">{elsewhere.map(row)}</ul>
        </>
      )}
    </div>
  );
}
