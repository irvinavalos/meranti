# Architecture
Rust owns files, processes and git. The UI holds editor state and calls typed commands.

## Map
| Path | Role |
|---|---|
| `src/api.ts` | Every command, its types, and the `files-changed` event |
| `src/App.tsx` | Tabs, buffers, saving, compiling, shortcuts, layout |
| `src/editor/setup.ts` | CodeMirror extensions, theme, line endings |
| `src/editor/latex.ts` | Colouring LaTeX: headings, environments, references and maths told apart |
| `src/editor/complete.ts` | When to suggest, ranking, inserting; texlab does the matching |
| `src/editor/structure.ts` | Headings and environments, read from the text in one pass and kept per document |
| `src/editor/changes.ts` | Marks for lines changed since the last commit |
| `src/editor/problems.ts` | Compile problems as marks on editor lines |
| `src/pdf/PdfPane.tsx` | PDF.js viewer: lazy pages, fit width, zoom |
| `src/pdf/find.ts`, `src/pdf/FindBar.tsx` | Searching in the PDF: the text of a page and where matches are; the field above the pages |
| `src/ProblemsPanel.tsx`, `src/Outline.tsx` | Presentational |
| `src/FileTree.tsx` | The file list, its menu and typing names; `App.tsx` does the work |
| `src/layout.ts`, `src/Divider.tsx` | Pane sizes that fit the window; the draggable line between panes |
| `src/Dialog.tsx`, `src/SettingsDialog.tsx`, `src/ShortcutsDialog.tsx` | Panels over the app; app shortcuts are off while one is open |
| `src/paths.ts` | Following paths through renames |
| `src/Palette.tsx`, `src/fuzzy.ts` | The palette; `App.tsx` lists its commands |
| `src/jumps.ts` | Going back and forward. `openFile` and `jumpTo` remember the place they leave; `loadFile` doesn't |
| `src/editor/links.ts` | What references, citations and includes point to |
| `src/shortcuts.ts` | Every shortcut, with the user's own keys on top; handlers, tooltips and the F1 list read it through `matches` and `keyOf` |
| `src/editor/keys.ts` | Runs CodeMirror's commands by those keys, in place of its own bindings |
| `src/session.ts`, `src/Welcome.tsx` | Recent projects and what was open in each, in `localStorage`; the page without a project |
| `src/prefs.ts` | Layout and appearance choices kept per computer in `localStorage`, not in the project |
| `src-tauri/src/lib.rs` | Command registration and managed state |
| `src-tauri/src/project.rs` | `resolve`, listing, `atomic_write`, main-file detection, watcher |
| `src-tauri/src/appearance.rs` | The user's themes (`themes/*.css` in the app's config folder, watched) and the list of fonts. In the UI: `src/useAppearance.ts`, `src/themes.ts` |
| `src/editor/vim.ts` | Vim mode: switching it for open files, its file commands, the keys the app leaves to it |
| `src/Preview.tsx` | A look at a file beside the list in the palette |
| `src/editor/options.ts` | What the user can choose about the editor, changed in open files at once; tidying before a save |
| `src/editor/spelling.ts`, `src/editor/prose.ts`, `src-tauri/src/spell.rs` | Checking spelling: marks, which words are prose, and the dictionaries and word lists. `src/useSpelling.ts` holds the language and the lists |
| `src-tauri/src/format.rs` | Formatting: tex-fmt proposes, and only changes that TeX can't see are taken over. `format` in `App.tsx` applies them as one step to undo |
| `src/editor/minimap.ts` | The picture of the file beside the text; a row for each line as it is wrapped |
| `src/MenuList.tsx` | Menus at the pointer: file list, spelling |
| `src/editor/place.ts`, `src/StatusCursor.tsx` | Cursor position and Vim's mode for the status bar, without drawing the whole app again |
| `src-tauri/src/compile/mod.rs` | `Engine` trait, `Tectonic`, `TexLive`, `build`, cancelling, settings |
| `src-tauri/src/compile/log.rs` | Engine output to `Diagnostic`s; samples in `testdata/` |
| `src-tauri/src/search.rs`, `src/SearchPanel.tsx` | Searching and replacing in all files. Rust only says what would change (`FileChange`); `changeFiles` in `App.tsx` does it, in the editor or on disk, and can take it back |
| `src/editor/count.ts`, `src/CountDialog.tsx` | Counting words, also of all files the main file includes |
| `src/editor/snippets.ts` | Expanding snippets with Tab, and putting commands and environments around text |
| `src/snippetSets.ts`, `src/useSnippets.ts`, `src/SnippetSettings.tsx`, `src/SnippetList.tsx`, `src/SnippetMenu.tsx` | Sets of snippets: those of Underleaf, which are on and which one wins; the user's own are in `localStorage`, and a project names those it uses in `underleaf.toml` |
| `src-tauri/src/templates.rs`, `src/NewProjectDialog.tsx`, `src/SaveTemplateDialog.tsx` | What new projects are made from. Built-in ones are in `src-tauri/templates/`, the homework ones put together from parts; the user's own are small projects in `templates/` in the app's config folder, edited by opening them. `<<title>>`, `<<author>>` and `<<course>>` are filled in |
| `src/preamble.ts` | What a snippet needs, whether the preamble has it, and where it goes; `provideFor` in `App.tsx` adds it |
| `src/editor/environment.ts` | Which `\begin` and `\end` belong together, and changing both names at once |
| `src-tauri/src/unsaved.rs` | Copies of unsaved text in the app's data folder, for after a crash; put back in the editor as an unsaved change (`openProject` in `App.tsx`) |
| `src-tauri/src/references.rs`, `src/editor/references.ts` | Finding and marking references to nothing and unused labels |
| `src/editor/maths.ts`, `src/editor/formula.ts` | Finding the formula at the cursor, and showing it with KaTeX, which is only loaded for this |
| `src-tauri/src/doi.rs`, `src/bibtex.ts`, `src/CitationDialog.tsx` | Looking up a DOI at doi.org when the user asks, and tidying the entry. The only place where Underleaf itself sends something to the internet |
| `src/Picture.tsx` | Viewing a picture, in place of the editor or in the palette |
| `src/editor/figure.ts`, `src-tauri/src/images.rs`, `src-tauri/src/dropped.rs` | Pictures pasted or dropped in: the figure to write, saving the file without replacing any, and reading what was dropped. The page gets no paths of files outside the project |
| `src-tauri/src/keys.rs`, `src/editor/keyAt.ts`, `src/RenameKeyDialog.tsx` | Where labels and citation keys are used, and renaming them |
| `src-tauri/src/lsp.rs` | Runs texlab; typed questions that carry the file's current text |
| `src-tauri/src/scripts.rs`, `src/scripts.ts`, `src/ScriptPanel.tsx` | Running the project's scripts: one at a time, in the project folder, ended with the app. Output comes as `script-output` events, limited so that a flood can't stall the window. Which projects may do so is in the app's config folder; `runScript` in `App.tsx` asks |
| `src-tauri/src/save_pdf.rs`, `src/handIn.ts` | Saving the PDF outside the project. Rust shows the dialog, so the UI never names such a place |
| `src/editor/where.ts` | Whether the cursor is in maths, prose, or a name; also in a formula that isn't finished |
| `src/editor/lists.ts` | Enter in a list |
| `src/documents.ts`, `documents()` in `project.rs` | Which document is compiled. Rust finds them and what they include, the UI picks; `compile` picks anew each time |
| `src/explain.ts` | What to do about TeX's common errors |
| `src/editor/insertFile.ts` | What a file of the project looks like in the text |
| `src/editor/scriptLanguage.ts` | Colours and indentation for scripts |
| `src-tauri/src/synctex.rs` | Source line to PDF place and back, from the `.synctex.gz` next to the PDF |
| `src-tauri/src/git/run.rs` | Finds the repository, runs `git`, switches off the project's own programs |
| `src-tauri/src/git/` | `mod.rs` commands, `status.rs` parsing, `commit.rs` staging and committing, `diff.rs` both versions of a changed file, `branch.rs`, `remote.rs` fetch, pull and push, `history.rs`, `merge.rs` conflicts, finishing and aborting |
| `src/git/` | `useGit.ts` state and running of git actions; `GitPanel.tsx` the Git tab; `DiffView.tsx` changes of one file, over the editor, built by `diffState.ts`; `words.ts`, `chunks.ts` and `hunks.ts` are pure |
| `src/merge/` | The merge view. `chunks.ts` compares three versions and `result.ts` tracks the decisions, both without a window; `panes.ts` shows three editors and keeps them level; `MergeView.tsx` also has the whole-file choice |
| `src-tauri/binaries/` | Bundled tools; git-ignored, from `scripts/fetch-tools.sh` |
| `samples/` | Projects used by the ignored Rust tests; `errors/` is broken on purpose, `momentum/` gets its data from `scripts/collisions.py`, and the courses `algebra/`, `combinatorics/` and `stochastic/` have a document for each week and a tour in its README |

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
3. Output goes to `.underleaf/tectonic/` or `.underleaf/texlive/`, in the same folder there as the document has in the project. `.underleaf/` ignores itself through its own `.gitignore`.
4. Live compile (off by default) does the same 0.8 s after the last edit, but `quiet`: no dialogs and no problems panel. If the last full build took over 3 s, it asks for a quick build: one pass that reuses the last build's files. A file that also changed on disk stops it, shown in the status bar, until a save settles it.
5. `CompileResult.pdf` is null if this run made no PDF; the UI keeps the last good one.

Settings (`engine`, `main`, `language` for spelling, and `snippets`) are in the project's `underleaf.toml`, edited in place so comments survive.
