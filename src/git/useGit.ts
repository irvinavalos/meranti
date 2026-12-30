import { useCallback, useEffect, useRef, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { api, type FileStatus, type GitError, type GitStatus } from "../api";

interface Editor {
  /** Folder of the open project. */
  project: string | null;
  /** Resolves to false if a file wasn't saved, because the user chose so or it failed. */
  saveAll: () => Promise<boolean>;
  /** Runs one job at a time together with saves and reloads. */
  queued: <T>(job: () => Promise<T>) => Promise<T>;
  /** Bring the editor in line with files that git may have changed. */
  reload: () => Promise<void>;
  /** Show a file in conflict; null if there are none left. */
  showConflict: (path: string | null) => void;
}

export const asError = (e: unknown): GitError =>
  typeof e === "object" && e !== null && "message" in e
    ? { detail: null, ...(e as { message: string }) }
    : { message: String(e), detail: null };

export function useGit({ project, saveAll, queued, reload, showConflict }: Editor) {
  /** Undefined until first read; null if the project isn't in a repository. */
  const [status, setStatus] = useState<GitStatus | null | undefined>(undefined);
  const [error, setError] = useState<GitError | null>(null);
  /** What git is doing for the user right now, like "Pushing". */
  const [busy, setBusy] = useState<string | null>(null);

  /** Good news worth a word, like "Up to date". */
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<"changes" | "history" | "branches">("changes");
  /** Kept here so that it survives closing the Git tab. */
  const [draft, setDraft] = useState("");
  /** Message for the merge commit; null until edited. */
  const [mergeDraft, setMergeDraft] = useState<string | null>(null);

  const asked = useRef(0);
  const refresh = useCallback(async () => {
    if (!project) return;
    const id = ++asked.current;
    try {
      const next = await api.gitStatus();
      if (id === asked.current) {
        setStatus(next);
        if (!next?.merge) setMergeDraft(null);
      }
      return next;
    } catch (e) {
      if (id === asked.current) setError(asError(e));
    }
  }, [project]);

  useEffect(() => {
    asked.current++;
    setStatus(undefined);
    setError(null);
    setNote(null);
    setDraft("");
    setMergeDraft(null);
    setView("changes");
    void refresh();
    // Commits made in a terminal don't touch the project's files.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const running = useRef(false);
  /**
   * Save open files, then do something the user asked for. With `files`, the
   * job may change the project's files: saves wait for it, unless it uses
   * `queued` itself. Resolves to whether it worked; errors end up in `error`.
   * After a job that results in "conflicts" or "resolved", the first file in
   * conflict is shown.
   */
  const run = useCallback(
    async (label: string, job: () => Promise<unknown>, files = false, queue = files): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      setBusy(label);
      setError(null);
      setNote(null);
      let result: unknown;
      try {
        if (!(await saveAll())) return false;
        result = await (queue ? queued(job) : job());
        return true;
      } catch (e) {
        const error = asError(e);
        if (error.message === "Stopped.") setNote("Stopped");
        else setError(error);
        return false;
      } finally {
        if (files) await reload();
        const first = (await refresh())?.files.find((f) => f.conflict);
        if (result === "conflicts" || result === "resolved") {
          setView("changes");
          showConflict(first?.path ?? null);
        }
        running.current = false;
        setBusy(null);
      }
    },
    [queued, refresh, saveAll, reload, showConflict],
  );

  /** The network part doesn't hold up saving; edits made meanwhile are saved before merging. */
  const pull = useCallback(
    () =>
      run(
        "Pulling",
        async () => {
          await api.gitFetch();
          if (!(await saveAll())) return;
          const result = await queued(api.gitMergeUpstream);
          if (result !== "conflicts") setNote(result === "nothing" ? "Up to date" : "Pulled");
          return result;
        },
        true,
        false,
      ),
    [queued, run, saveAll],
  );

  /** Merge another branch into the current one. */
  const mergeBranch = useCallback(
    (name: string, remote: string | null) =>
      run(
        "Merging",
        async () => {
          const result = await api.gitMergeBranch(name, remote);
          if (result !== "conflicts") setNote(result === "nothing" ? `${name} has nothing new` : `Merged ${name}`);
          return result;
        },
        true,
      ),
    [run],
  );

  const push = useCallback(
    () =>
      run("Pushing", async () => {
        await api.gitPush();
        setNote("Pushed");
      }),
    [run],
  );

  const discard = useCallback(
    async (file: FileStatus) => {
      const { path, from } = file;
      const what =
        from ? `Undo renaming ${from} to ${path}? Any changes to it go too.`
        : file.staged === "added" || (!file.staged && file.unstaged === "added") ? `Discard ${path}? It is new, so no commit has it.`
        : `Discard your changes to ${path}? It goes back to how it was in the last commit.`;
      const again = status?.files.some((f) => f !== file && f.path === path);
      const gone = !again && ((file.unstaged === "deleted" && !file.staged) || (file.staged === "deleted" && !file.unstaged));
      // Bringing a file back loses nothing.
      if (!gone && !(await ask(`${what} Your version goes to the trash.`, { title: "Discard changes", kind: "warning", okLabel: "Discard", cancelLabel: "Cancel" }))) return;
      if (await run("Discarding", () => api.gitDiscard(path, from), true)) setNote(gone ? `Brought back ${path}` : `Discarded the changes to ${path}`);
    },
    [run, status],
  );

  return { discard, view, setView, status, error, setError, note, busy, pull, push, mergeBranch, draft, setDraft, mergeDraft, setMergeDraft, refresh, run };
}

export type Git = ReturnType<typeof useGit>;
