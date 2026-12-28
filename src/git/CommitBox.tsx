import { useState } from "react";
import { api, type GitStatus } from "../api";
import type { Git } from "./useGit";

export function CommitBox({ git, status }: { git: Git; status: GitStatus }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const staged = status.files.filter((f) => f.staged).length + status.stagedOutside;
  const ready =
    git.busy === null &&
    (staged > 0 || status.unfinished === "merge") &&
    git.draft.trim() !== "" &&
    (status.identity || (name.trim() !== "" && email.trim() !== ""));

  const commit = async () => {
    if (!ready) return;
    // Hooks may rewrite files, so this counts as changing them.
    const done = await git.run(
      "Committing",
      async () => {
        if (!status.identity) await api.gitSetIdentity(name, email);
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
      {!status.identity && (
        <>
          <p className="where">Git records who made each commit:</p>
          <input aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
          <input
            aria-label="Your email"
            placeholder="Your email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </>
      )}
      <textarea
        aria-label="Commit message"
        placeholder="What did you change?"
        value={git.draft}
        // The text must stay what was committed.
        readOnly={git.busy === "Committing"}
        onChange={(e) => git.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          void commit();
        }}
      />
      {status.stagedOutside > 0 && (
        <p className="where">Also includes {status.stagedOutside} staged outside this folder.</p>
      )}
      <button className="primary" disabled={!ready} title="Commit the ticked changes (Ctrl+Enter)">
        {staged > 0 ? `Commit ${staged} file${staged === 1 ? "" : "s"}` : "Tick files to commit"}
      </button>
    </form>
  );
}
