# Architecture
Rust owns files, processes and git. The UI holds editor state and calls typed commands.

What each file does is in `docs/map.md`; grep it.

New command: write it in Rust, register it in `lib.rs`, wrap it in `api.ts`.

## State in App.tsx
- One `EditorView`. Each open file has a `Buffer` (`src/buffer.ts`) in the `buffers` ref; `saved` is the text last seen on disk.
- The visible file's current state lives in the view, not in its buffer. Always read through `stateOf(path)`.
- Dirty means `docText(state) !== saved`. `isChanged` finds out without making that text, as it runs on every key press.
- The PDF pane, diffs and the merge view load after the window has drawn (`lazy` in `App.tsx`). Don't import them, or PDF.js, from what loads at the start.

## Saving
`write_text(path, content, expected)` returns `false` and writes nothing if the disk no longer matches `expected`; the UI then asks. Outside edits reload clean buffers only. Saves nobody asked for (live compile, `autosave`) are `quiet`: they leave such a file alone, name it in the status bar, and go on with the others. Saves, reloads and project switches go through `queued`, one at a time, so none acts on a stale read.

Renaming and deleting save the files first, then run in `queued`, so no save can bring back the old name. A renamed file keeps its undo steps. Deleting means the system's trash; if that fails, the file stays.

## Git
- All calls go through `Repo::read` (anything automatic: no hooks, no locks, no network) or `Repo::write` (the user asked). Both run in the repository's top folder, which may be above the project; paths sent to the UI are relative to the project.
- UI actions go through `run` in `useGit.ts`, which saves open files first. Pass `files` if the action may change files: it then runs in `queued`, and `reload` in `App.tsx` updates open files and settings afterwards. Network calls must not run in `queued`, or saving would wait for them.
- Status is read again after file changes, after actions, and when the window gets focus, since `.git` isn't watched.

## Merging
- Git's index holds the three versions of a file in conflict. Resolving puts the result in the index first, then writes the file; the file keeps git's markers until then.
- Half-resolved files are drafts in the app's data folder (`merges/`), named after the repository, the path and the three versions. They go when the merge is finished or aborted.
- "Yours" is always the user's work: `merge.rs` swaps git's sides during a rebase. The UI never does.
- Aborting restores only files the merge touched, which `git merge-tree` computes again, and leaves all other edits.

## Compiling
1. Ctrl+S, Ctrl+Enter or the button saves everything, then calls `compile`.
2. A new build cancels the running one (process group killed). `buildId` in the UI drops stale results.
3. Output goes to `.meranti/tectonic/` or `.meranti/texlive/`, in the same folder there as the document has in the project. `.meranti/` ignores itself through its own `.gitignore`.
4. Live compile (off by default) does the same 0.8 s after the last edit, but `quiet`: no dialogs and no problems panel. If the last full build took over 3 s, it asks for a quick build: one pass that reuses the last build's files. A file that also changed on disk stops it, shown in the status bar, until a save settles it.
5. `CompileResult.pdf` is null if this run made no PDF; the UI keeps the last good one.

Settings (`engine`, `main`, `language` for spelling, and `snippets`) are in the project's `meranti.toml`, edited in place so comments survive.
