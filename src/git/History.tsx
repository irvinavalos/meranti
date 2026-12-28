import { useEffect, useState } from "react";
import { api, type Commit, type CommitFile } from "../api";
import type { Shown } from "./DiffView";
import { FileName, Letter } from "./FileName";
import { asError, type Git } from "./useGit";

/** Commits that `git_log` returns at a time. */
const PAGE = 100;

interface Props {
  git: Git;
  shown: Shown | null;
  onShow: (change: Shown) => void;
}

const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function History({ git, shown, onShow }: Props) {
  /** Null while loading. */
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [files, setFiles] = useState<CommitFile[] | null>(null);
  const { setError, status } = git;

  // Branch names move along when something is committed, pushed or fetched.
  const version = [status?.branch, status?.head, status?.ahead, status?.behind].join();
  useEffect(() => {
    let current = true;
    api.gitLog(0).then(
      (page) => {
        if (!current) return;
        setCommits(page);
        setMore(page.length === PAGE);
      },
      (e) => current && setError(asError(e)),
    );
    return () => {
      current = false;
    };
  }, [setError, version]);

  useEffect(() => {
    let current = true;
    setFiles(null);
    if (open) api.gitCommitFiles(open).then((f) => current && setFiles(f), (e) => current && setError(asError(e)));
    return () => {
      current = false;
    };
  }, [open, setError]);

  const loadMore = async () => {
    try {
      const page = await api.gitLog(commits?.length ?? 0);
      setMore(page.length === PAGE);
      // Drop repeats, in case a commit was made meanwhile.
      setCommits((all) => [...(all ?? []), ...page.filter((c) => !all?.some((o) => o.id === c.id))]);
    } catch (e) {
      setError(asError(e));
    }
  };

  if (!commits) return <div className="history" />;
  return (
    <ul className="history" aria-label="Commits">
      {commits.map((c) => (
        <li key={c.id}>
          <button className="row commit-row" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
            <span className="grow" title={c.subject}>{c.subject}</span>
            <span className="grow where" title={when(c.time)}>
              {c.refs.map((r) => <span key={r} className="ref">{r}</span>)}
              {when(c.time)}
            </span>
          </button>
          {open === c.id && (
            <div className="details">
              <p className="where">{c.author}, {c.id.slice(0, 7)}</p>
              {c.body && <p>{c.body}</p>}
              <ul>
                {files?.map((f) => (
                  <li key={f.path}>
                    <button
                      className={"row" + (shown?.commit?.id === c.id && shown.path === f.path ? " active" : "")}
                      title={f.from ? `${f.from} → ${f.path}` : f.path}
                      onClick={() => onShow({ path: f.path, commit: { id: c.id, subject: c.subject, from: f.from } })}
                    >
                      <FileName path={f.path} />
                      <Letter kind={f.change} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
      {commits.length === 0 && <li className="hint where">Nothing has been committed yet.</li>}
      {more && (
        <li><button className="row panel-foot" onClick={() => void loadMore()}>Older commits…</button></li>
      )}
    </ul>
  );
}
