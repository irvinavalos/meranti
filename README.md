# Underleaf

An offline desktop editor for LaTeX projects, with the LaTeX engine built in.

## Run it

    pnpm install
    pnpm fetch-tools     # downloads the bundled LaTeX engine (once)
    pnpm tauri dev       # or: pnpm tauri build --debug --no-bundle

Pass a folder to open it straight away: `src-tauri/target/debug/underleaf samples/article`.

Ctrl+S saves and compiles, Ctrl+O opens a folder, Ctrl+W closes a tab.
F1 lists all shortcuts. Ctrl+, opens the settings: theme, text size, engine and main file.
Ctrl+J shows the cursor's line in the PDF; double-click (or Ctrl+click) the PDF to go to its source.
Commands, citations and labels are suggested as you type: Enter accepts, Ctrl+Space asks.
Right-click the file list, or press F2 or Delete there, to add, rename or remove files; removed files go to the trash.
The outline under the file list jumps to headings, figures and labelled equations.
F8 and Shift+F8 step through compile problems in the open file.

The status bar sets where the PDF goes (left, right or hidden) and has a **Live** switch,
which saves and compiles shortly after you stop typing. Drag the lines between panes to
resize them; double-click one to reset it.

## Git

The **Git** tab beside the file list uses your installed `git`, with your own keys and logins.
Tick files, or open one and tick single changes, then describe them and commit (Ctrl+K, Ctrl+Enter).
F7 and Shift+F7 step through the changes of a file. The branch name opens the list of branches;
the arrows pull and push. Conflicting changes can't be combined yet: such a pull changes nothing.

Hooks, filters and other programs that came with a project stay switched off until you allow them.

## LaTeX engines

- **Built-in** (Tectonic): downloads each package the first time it is used, then works offline.
- **TeX Live**: uses your installed `latexmk`. Put `% !TEX program = lualatex` (or `xelatex`)
  at the top of the main file to change program. Project `.latexmkrc` files are ignored,
  because they can run arbitrary code.

The choice is stored per project in `underleaf.toml`. Build output goes to `.underleaf/`,
which git ignores automatically.

## Tests

    cd src-tauri
    cargo test                        # quick
    cargo test -- --include-ignored   # also compiles samples with both engines
