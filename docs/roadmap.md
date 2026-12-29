# Roadmap

## Status
- [x] 1. Skeleton: open folder, edit, save, PDF rendering
- [x] 2. Compile and preview: both engines, problems panel, engine switch
- [x] 2.5 Preview layout and live compile
- [x] 3. LaTeX smarts
- [x] 4. Everyday git
- [x] 5. 3-way merge view
- [ ] **6. Polish and packaging (next)**

Not yet checked by hand in the real app: git over real SSH and HTTPS logins, commit signing.
Not built: starting a rebase or a stash in the UI (their conflicts can be resolved, once started elsewhere); finishing `git am`; discarding changes and amending a commit in the Git tab; correcting `\input` and the like when a file is renamed; viewing images.

## 2.5 Preview layout and live compile
- [x] PDF position: left, right or hidden; remembered between sessions.
- [x] Draggable dividers between panes; sizes remembered.
- [x] Live compile switch: recompile shortly after typing stops. It must autosave, since engines read from disk. If a file changed on disk, pause instead of prompting mid-typing. A newer build already cancels the older one.

## 3. LaTeX smarts
- [x] texlab, bundled and relayed by Rust (`src-tauri/src/lsp.rs`): completion for commands, citations, labels.
- [x] Outline of the open file, from texlab. Later: one outline across `\include`d files.
- [x] Show compile diagnostics inline in the editor.
- [x] Source/PDF jumping both ways. Parse `.synctex.gz` in Rust (`src-tauri/src/synctex.rs`), no `synctex` command. Both engines already write it.

## 4. Everyday git (`src-tauri/src/git/`, `src/git/`)
- [x] Status: a Git tab beside the file list. A project's own hooks, filters and helpers stay off until allowed.
- [x] Stage by file (a tick per file), commit, start a repository, ask for name and email
- [x] Diff: click a changed file. Changed words are marked inside the line.
- [x] Stage by hunk: a tick beside each change in the diff
- [x] Branches: switch, start, delete if nothing is lost, merge one into the current one.
- [x] Fetch, pull, push. Pulling merges if both sides have commits.
- [x] History: commits of the current branch, their files and changes. Later: the history of one file.

- Use the system `git` with machine-readable output (`--porcelain=v2 -z`), so SSH keys, credential helpers and hooks work.
- Readable auth errors; never hang on a hidden password prompt.
- Word-level diffs: LaTeX paragraphs are often one long line.
- Save open files before any git operation.
- Test against temporary repos with a local bare remote.

## 5. 3-way merge view (`src/merge/`) — the headline feature
- [x] Compare both sides with their base (`src/merge/chunks.ts`): pure and tested.
- [x] Notice an unfinished merge, rebase or stash pop; finish or abort it from the Git tab (`merge.rs`).
- [x] The merge view: yours (read-only) | result (editable) | theirs (read-only), scrolling together.
- [x] Whole-file choice for binary files and missing stages.
- [x] Pull starts a conflicting merge; merge a branch from the branch list.

- Read base/ours/theirs from index stages 1/2/3. A missing stage (add/add, delete/modify) or a binary file gets a whole-file choice.
- Apply non-conflicting changes automatically; per conflict offer yours / theirs / both / manual edit. Word-level highlighting.
- A file is resolved only when no conflicts remain. Always offer abort. Offer a test compile before the merge commit.
- Merge, rebase and stash-pop conflicts all land here. Rebase swaps ours/theirs, so label panes by branch or commit name.

## 6. Polish and packaging
- [x] Settings (Ctrl+,): theme, editor text size, PDF position, live compile; the project's engine and main file.
- [x] Shortcuts: one list (F1) that also supplies the tooltips.
- [x] File actions: create, rename and delete in the file list. Deleting moves to the system's trash.
- [x] A look closer to modern code editors: icon bar, flat tabs, thin status bar, neutral colours. Then a calmer second version: bundled fonts, rounded panels, fewer lines and controls.
- [x] Themes: eight built in, and the user's own as CSS files that apply as they are saved. Any installed font for the interface and the editor; line spacing and ligatures.
- [x] Vim mode in the editor (not in the merge view). No `.vimrc`.
- [x] Dark PDF pages, by a button above the PDF. Pictures keep their colours, except scans that fill a page.
- [x] Offline packages: a button that downloads common Tectonic packages, with progress and cancel. Also offered when a compile fails for lack of a connection.
- [x] README, and the packaged app tried on published theses (up to 322 pages): clearer reasons when the engine gives up, no font chatter among the warnings, no macros in the outline.
- [x] Faster live compile of long documents: one pass that continues from the last build (322 pages: about 20 s instead of 55 to 70). Compile still builds from nothing.

## 7. Modernising, after VS Code, Helix and IntelliJ
- [x] Typing costs the same however long the open files are, and the window draws before PDF.js and the merge view have loaded.
- [x] Folding of sections and environments, several cursors, and marks beside lines changed since the last commit; a click on one shows the changes.
- [x] One palette for files (Ctrl+P), commands (Ctrl+Shift+P), headings and lines. Breadcrumbs above the editor, and the current heading marked in the outline.
- [x] Go to a label, citation or included file (F12 or Ctrl+click), go back and forward (Alt+Left and Right), and a short description on hover.
- [x] Search in all files (Ctrl+Shift+F), unsaved text included. Later: replacing in all of them.
- [x] Hide the side panel (Ctrl+B); switch tabs from the keyboard.
- [x] A project reopens with its tabs and cursors as they were; recent projects on the welcome page and in the palette.

## 8. A restyle, after Terax, NvChad, Helix, Zed and Cursor
- [x] Depth and colour: the frame is lighter than the panels in dark mode, the chrome is neutral, and the accent is for small signals.
- [x] Side panel: a panel of its own, with Files, Search and Git at its foot instead of the icon bar; settings and shortcuts in the status bar.
- [x] Tabs and toolbar: underlined tabs with file icons, a quiet Compile button.
- [x] Status bar: Vim mode, branch, problems, cursor position, live compile, panel switches.
- [x] Editor: separate colours for sections, environments, references, maths and comments; a rounded current line.
- [x] Palette, menus, dialogs and welcome page in the same style; a preview beside the files in the palette.
- [x] Git, diff and merge views to match.
- [x] Settings for row spacing, corners, animations (off at first) and outlined status bar buttons (on).
- [x] The editor options usual elsewhere: relative line numbers, wrapping, ruler, guides, visible spaces, cursor shape, indentation, tidying on save, text size from the keyboard. Settings in sections.
- [x] A top bar like that of Terax, for the panel switches, the project, finding files, shortcuts and settings.

## 9. What other editors have and Meranti lacks (next)
Wanted by the user, in this order:
- [x] Checking spelling: offline, skipping commands, maths and keys; suggestions, a personal and a project word list, choice of language. Off at first.
- [x] Changing keyboard shortcuts, in the list on F1, with a warning when two clash and a way back to the defaults. Vim keeps its keys while writing.
- [x] Formatting the LaTeX source, on request and optionally on save, without changing the PDF. Long lines, tables and `.bib` files stay as they are.
- [x] Saving by itself without compiling: after a pause, or on leaving the file or window. Off at first.
- [x] A minimap, off at first.

Agreed on (Dec 2026), after those:
- [x] Searching inside the PDF, also words divided over two lines.
- [x] Renaming a label or citation key everywhere it is used (F2).
- [x] Replacing in all files, with a preview; both can be undone together, also in files that aren't open.
- [x] Viewing images; pasting or dropping one in as a figure.
- [x] Word count, of the selection, the file and the document (in the palette).
- [x] Reopening closed tabs (Ctrl+Shift+T).
- [x] Snippets of the user's own; wrapping the selection in a command or environment.
- [x] Getting back unsaved text after a crash.
- [x] Marking references to nothing and labels never used (off at first).
- [x] A look at the formula at the cursor (off at first).
- [x] Renaming \begin and \end together (off at first).
- [x] Adding a citation from a DOI or an arXiv number (needs a connection).

Put off: two files side by side (the app is built around one editor), headings that stay at the top while scrolling, a focus mode, searching the settings, reordering tabs. Left out for now: pinning tabs, exporting settings.

## 10. Starting quickly: snippet sets and templates
A project folder is the workspace: what is chosen for it is in its `meranti.toml`, so there is no second thing to manage.
- [x] Snippets in sets, turned on per project or by default; six come with Meranti (logic, everyday maths, proofs, algebra, combinatorics, probability). Of two snippets with the same name, that of the set that comes first is used, and the settings say so.
- [x] The sets of the open project in the status bar: a button with their number opens a list to turn them on and off, look into one, or make a new one.
- [x] What a snippet needs from the preamble is added, or offered, with a way back; where that could collide, Meranti says what to do instead.
- [x] New projects from templates: seven built in, others the user's own (saved from a project, or taken from any .tex file), each with its sets of snippets.

## 11. Numbers from scripts
- [x] A sample whose plots, table and numbers all come from a Python script (`samples/momentum`): conservation of momentum in simulated collisions.
- [x] Running a script (Python, R, Julia, Octave) with a button or F5: its output below the text, errors that lead to their line, Stop, and a fresh PDF if it changed any files. Never by itself, and only in projects where the user allowed it.

Left out on purpose: cells, a debugger, looking at variables, installing packages.

## 12. A sheet of homework, from start to finish
From a walk through a week of homework, looking for what gets in the way.
- [x] Typing `''` or a prime no longer leaves a second quote behind.
- [x] Tab knows maths from prose: a formula from Meranti's sets gets its dollar signs, and words such as “and” or “empty” stay words. Snippets work inside a solution or proof without losing the place.
- [x] Enter after an `\item` starts the next one; on an empty one it ends the list. Shift+Enter makes a plain line.
- [x] A folder with several documents: the open one is compiled, or the one that the open file belongs to. Each keeps its own PDF, problems and place. The file menu can fix one with “Always compile this file”.
- [x] Errors name the unknown command, and the common ones say in a sentence what to do, with the package if Meranti knows it.
- [x] Snippets are found by what they put in, in the palette, and by the start of their name with Ctrl+Space.
- [x] The file menu puts a picture, a `.tex` file or a table of data into the text; snippets `tab`, `fig` and `plot`.
- [x] A course of abstract algebra as a sample (`samples/algebra`), and what using it showed: problems in the outline say how they begin, Enter twice goes below a list, `in` is a snippet, the last document is remembered, missing files are explained.
- [x] Courses of combinatorics and stochastic processes as samples too (`samples/combinatorics`, `samples/stochastic`), each with a script behind its tables and plots. A line that is too wide no longer brings a warning without a reason along.
- [x] A new name: Meranti, before that Underleaf. Settings, themes, templates and unsaved text move along, and projects with an `underleaf.toml` keep working. Still to come: an icon of its own (it is that of Tauri).
- [x] Saving the PDF as a file (Ctrl+Shift+S), compiled anew if it is behind the text, with a warning about errors and question marks.

Later, not started; ask before beginning:
- Licences: one for Meranti (undecided), notices for bundled tools and libraries. So far: Tectonic MIT, texlab GPL-3.0, biber Artistic 2.0, libxcrypt LGPL 2.1+, the fonts Inter and JetBrains Mono OFL 1.1, KaTeX and its fonts MIT, spellbook MPL-2.0, ureq MIT or Apache-2.0, tex-fmt MIT, and the dictionaries, each with its licence beside it (German is GPL-2.0 or 3.0, Italian GPL-3.0; the others are freer). Check what is packed inside the binaries before any public release.
- Arch package and AppImage. Packagers strip programs, which may break biber's self-contained binary. An AppImage's library paths must not reach the system's `git`, `ssh` and `latexmk`.
- Faster still: every pass rewrites the whole PDF, which takes most of the time when figures are large (46 of 51 s in one thesis).

## Not in v1
Real-time collaboration, Word-like editing, PDF comparison between commits, GitHub pull requests, macOS/Windows builds, AI features.
