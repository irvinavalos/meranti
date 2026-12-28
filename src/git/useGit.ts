import { useCallback, useEffect, useRef, useState } from "react";
import { api, type GitError, type GitStatus } from "../api";

interface Editor {
  /** Folder of the open project. */
  project: string | null;
  /** Resolves to false if a file wasn't saved, because the user chose so or it failed. */
  saveAll: () => Promise<boolean>;
  /** Runs one job at a time together with saves and reloads. */
  queued: <T>(job: () => Promise<T>) => Promise<T>;
  /** Bring the editor in line with files that git may have changed. */
  reload: () => Promise<void>;
}

export const asError = (e: unknown): GitError =>
  typeof e === "object" && e !== null && "message" in e
    ? { detail: null, ...(e as { message: string }) }
    : { message: String(e), detail: null };

export function useGit({ project, saveAll, queued, reload }: Editor) {
  /** Undefined until first read; null if the project isn't in a repository. */
  const [status, setStatus] = useState<GitStatus | null | undefined>(undefined);
  const [error, setError] = useState<GitError | null>(null);
  /** What git is doing for the user right now, like "Pushing". */
  const [busy, setBusy] = useState<string | null>(null);

  /** Kept here so that it survives closing the Git tab. */
  const [draft, setDraft] = useState("");

  const asked = useRef(0);
  const refresh = useCallback(async () => {
    if (!project) return;
    const id = ++asked.current;
    try {
      const next = await api.gitStatus();
      if (id === asked.current) setStatus(next);
    } catch (e) {
      if (id === asked.current) setError(asError(e));
    }
  }, [project]);

  useEffect(() => {
    asked.current++;
    setStatus(undefined);
    setError(null);
    setDraft("");
    void refresh();
    // Commits made in a terminal don't touch the project's files.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const running = useRef(false);
  /**
   * Save open files, then do something the user asked for. With `files`, the
   * job may change the project's files, so saves wait for it. Resolves to
   * whether it worked; errors end up in `error`.
   */
  const run = useCallback(
    async (label: string, job: () => Promise<unknown>, files = false): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      setBusy(label);
      setError(null);
      try {
        if (!(await saveAll())) return false;
        await (files ? queued(job) : job());
        return true;
      } catch (e) {
        setError(asError(e));
        return false;
      } finally {
        if (files) await reload();
        await refresh();
        running.current = false;
        setBusy(null);
      }
    },
    [queued, refresh, saveAll, reload],
  );

  return { status, error, setError, busy, draft, setDraft, refresh, run };
}

export type Git = ReturnType<typeof useGit>;
