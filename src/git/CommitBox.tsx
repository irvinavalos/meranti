import { useState, type ReactNode } from "react";
import { api, type GitStatus } from "../api";
import type { Git } from "./useGit";
import { matches, tip } from "../shortcuts";

/** Asks who the user is, if git doesn't know. Call `save` before committing. */
export function useIdentity(status: GitStatus): { fields: ReactNode; ready: boolean; save: () => Promise<void> } {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  if (status.identity) return { fields: null, ready: true, save: async () => {} };
  return {
    ready: name.trim() !== "" && email.trim() !== "",
    save: () => api.gitSetIdentity(name, email),
    fields: (
      <>
        <p className="where">Git records who made each commit:</p>
        <input aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Your email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </>
    ),
  };
}

export function CommitBox({ git, status }: { git: Git; status: GitStatus }) {
  const identity = useIdentity(status);
  const staged = status.files.filter((f) => f.staged).length + status.stagedOutside;
  const ready =
    git.busy === null &&
    staged > 0 &&
    git.draft.trim() !== "" &&
    identity.ready;

  const commit = async () => {
    if (!ready) return;
    // Hooks may rewrite files, so this counts as changing them.
    const done = await git.run(
      "Committing",
      async () => {
        await identity.save();
        await api.gitCommit(git.draft);
      },
      true,
    );
    if (done) git.setDraft("");
  };

  return (
    <form
      className="commit"
      onSubmit={(e) => {
        e.preventDefault();
        void commit();
      }}
    >
      {identity.fields}
      <textarea
        aria-label="Commit message"
        placeholder="What did you change?"
        value={git.draft}
        // The text must stay what was committed.
        readOnly={git.busy === "Committing"}
        onChange={(e) => git.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (!matches(e, "commit")) return;
          e.preventDefault();
          void commit();
        }}
      />
      {status.stagedOutside > 0 && (
        <p className="where">Also includes {status.stagedOutside} staged outside this folder.</p>
      )}
      <button className="primary" disabled={!ready} title={tip("Commit the ticked changes", "commit")}>
        {staged > 0 ? `Commit ${staged} file${staged === 1 ? "" : "s"}` : "Tick files to commit"}
      </button>
    </form>
  );
}
