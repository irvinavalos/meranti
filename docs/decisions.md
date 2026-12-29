# Decisions and quirks

## Decisions
| Choice | Why |
|---|---|
| Tauri 2, not Electron or the IntelliJ Platform | Small app; chosen by the user. Tauri 3 was still alpha (Dec 2026) |
| Tectonic by default, TeX Live as a switch | Works out of the box; TeX Live covers offline gaps and incompatible documents |
| System `git`, not a library | Keeps the user's SSH keys, credential helpers and hooks |
| Typed Rust commands for texlab, not raw LSP in the UI | Paths go through `project::resolve`; no protocol state in the UI |
| Full 3-way merge in v1 | User's explicit choice |
| `latexmk -norc` | `.latexmkrc` is Perl, so opening someone's project would run code. `% !TEX program =` covers engine choice |
| spellbook with Hunspell dictionaries, not WebKitGTK's checker | WebKitGTK needs dictionaries on the system, and can't skip citation keys or keep a word list per project. nspell is unmaintained since 2021 |
| The project's words are in `meranti-words.txt` | Plain text beside `meranti.toml`, so git shares it with co-authors |
| tex-fmt behind a check of our own, not latexindent | In tests both changed the PDF of an `alltt` block; tex-fmt also added a space before a `tabular` inside a line and broke `First\\item` (its issue 167), so its output is never used as it is. latexindent is GPL, 8 MB and 100 times slower. `cargo test pdfs_stay -- --ignored` compares PDFs; `FORMAT_CORPUS` names a folder with more projects |
| A minimap of our own | `@replit/codemirror-minimap` was last released in 2023 and has an open issue about wrapped lines, which are the default here |
| Panics unwind, also in release builds | A panic in tex-fmt is caught instead of closing the app with unsaved text |
| App id `io.github.irvinavalos.meranti` | Matches the GitHub account. The folders of the earlier ids are moved at startup (`lib.rs`) |
| The name Meranti (Dec 2026, before that Underleaf) | A tree with winged fruits, chosen by the user. Maple is a maths program and Samara a trademark for software. No register of trademarks has been searched |
| Similar apps: PaperForge, FreeLeaf, Syrax | From search summaries, none clearly has both a bundled engine and a 3-way merge |

## git
- Plain `git status` can run a repository's own programs: `core.fsmonitor`, `filter.*`, the `post-index-change` hook and `hook.*.command` settings (all confirmed by test). `git clone` never brings these, but a copied or unzipped folder does.
- So settings from the project's config that name programs are overridden through `GIT_CONFIG_COUNT`, unless the user allows them; the permission lapses when a program changes. The user's own global settings are trusted. A new git feature that runs programs needs a line in `harmless` (`run.rs`).
- An empty merge driver silently drops their side, so drivers are replaced by `git merge-file`.
- Submodules are run without our overrides, so we never look inside them.
- Pushing to a remote that is a folder runs that folder's hooks, so a folder that may have come with the project (inside it, or a relative path) counts as one of its programs.
- Pull always merges and ignores `pull.rebase`. A merge without conflicts is committed at once; one with conflicts waits for the merge view.
- `git merge --abort` deletes files staged during the merge, and `git rebase --abort` discards every uncommitted edit (both confirmed by test). `merge.rs` prevents both.
- An unfinished rebase may have `exec` steps, so those count as the project's own programs.
- Git starts without a terminal (`setsid`), so ssh and gpg fail or use a graphical prompt instead of waiting unseen.

## Tectonic
- Downloads each package on first use, then works offline from its cache.
- Stops at the first error unless given `-Z continue-on-errors`; with it, the exit code is 0 despite errors.
- Errors with file:line are on stderr and repeat for every pass. Reference warnings are only in the `.log`.
- Prints `\input{parts/x}` without `.tex` (handled by `project_path`).
- Can't include some EPS images (no Ghostscript), and lacks the line-breaking data that Korean and similar packages ask for. `beyond_tectonic` explains both.
- When XeTeX or xdvipdfmx gives up, the reason is on the `caused by:` line after the error.
- A warning may have its text on the next line. Font sizes are reported as warnings; `is_chatter` drops them.
- Quick builds keep the `.aux`, `.bbl` and similar files (`--keep-intermediates`) and read them back through `-Z search-path` with `--reruns 0`. `--untrusted` silently ignores the search path, so quick builds leave it out; shell escape is off by default, and `no_build_runs_commands` checks that.
- Files beside the source win over the search path, so leftovers of other programs, such as `main.bbl`, are passed to `--hide`.
- With no cache and no network it panics with "this bundle isn't cached".

## biber
- Must match the biblatex in Tectonic's packages: biblatex 3.17 needs biber 2.17. A newer biber fails.
- Tectonic prefers an executable named `tectonic-biber` on PATH.
- It needs `libcrypt.so.1`, absent on current Arch, so that ships in `binaries/lib` behind a wrapper script.
- TeX Live with biblatex is untested: the user's machine has no system biber.

## texlab
- On finding a `.latexmkrc` it runs `latexmk` on it, which executes the project's Perl. It is started with a `PATH` on which nothing exists; a test covers this. Completion doesn't need any programs.
- Offers no commands when the cursor is at the very end of the text, so we send an extra final newline.
- After `didClose` it keeps the last text it was sent, so send the text on disk first.

## latexmk
- Won't create subfolders in the output folder for `\include`; `mirror_folders` does.
- `max_print_line=10000` stops log lines from wrapping.

## WebKitGTK and CodeMirror
- `@codemirror/merge` joins changes with one equal line between them, so neighbouring paragraphs became one change. `src/git/chunks.ts` replaces its `Chunk.build`; a test fails if an update stops using that.
- CodeMirror estimates the height of lines out of sight, and a block widget there changes the estimate. So the merge view's spacers stay at fixed places, even with no height; ones that came and went never settled.
- After a change of text size, CodeMirror measures its lines again only if its theme changes (`remeasureEditors`).
- `type="search"` fields swallow Escape, so dialogs use plain text fields.
- PDF.js uses its `legacy` build, for WebKit compatibility.
- App shortcuts listen in the capture phase, because CodeMirror binds Ctrl+Enter.
- After a native `<select>` closes, the next press sends no `pointerdown`; dragging uses mouse events.
- Files dropped on the page: WebKitGTK gives the page an empty list, and then opens the file in place of the app. So drops go through Tauri's native event (`dropped.rs`), and `stay_in_app` in `lib.rs` refuses every other address.
