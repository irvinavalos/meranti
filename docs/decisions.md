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
| Similar apps: PaperForge, FreeLeaf, Syrax | From search summaries, none clearly has both a bundled engine and a 3-way merge |

## Tectonic
- Downloads each package on first use, then works offline from its cache.
- Stops at the first error unless given `-Z continue-on-errors`; with it, the exit code is 0 despite errors.
- Errors with file:line are on stderr and repeat for every pass. Reference warnings are only in the `.log`.
- Prints `\input{parts/x}` without `.tex` (handled by `project_path`).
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
- PDF.js uses its `legacy` build, for WebKit compatibility.
- App shortcuts listen in the capture phase, because CodeMirror binds Ctrl+Enter.
- After a native `<select>` closes, the next press sends no `pointerdown`; dragging uses mouse events.
