<img src="src-tauri/icons/128x128.png" alt="" width="72" align="right">

# Meranti

An offline desktop editor for LaTeX projects, with the LaTeX engine and git built into the interface.
No account, no LaTeX setup, and your projects stay plain folders. For Linux (x86-64), in development.

- Compiles with a bundled engine, or with your TeX Live
- PDF beside the text, with jumps both ways and optional live compile
- Suggestions for commands, citations and labels; problems marked in the text
- Git without a terminal: commit single changes, branch, push, pull, and merge conflicts side by side

## Install

For Linux on x86-64, from the [releases](https://github.com/irvinavalos/meranti/releases):

- **Any distribution** as new as Ubuntu 22.04: download the `.AppImage`, allow it to run (`chmod +x`), and open it.
- **Arch**, also to update (`paru -U` and `sudo pacman -U` do the same):

      curl -LO https://github.com/irvinavalos/meranti/releases/latest/download/meranti-x86_64.pkg.tar.zst
      yay -U meranti-x86_64.pkg.tar.zst

The Git panel uses your installed `git`.

## Build it


Needs [Rust](https://rustup.rs), Node.js with pnpm, and
[Tauri's Linux libraries](https://tauri.app/start/prerequisites/#linux).

    pnpm install
    pnpm fetch-tools     # downloads the bundled tools (once)
    pnpm tauri build --debug --no-bundle
    src-tauri/target/debug/meranti samples/article

The folder is optional. For work on Meranti itself, `pnpm tauri dev` reloads as you edit.
[docs/packaging.md](docs/packaging.md) tells how releases are made.

## Using it

The foot of the side panel switches between **Files**, **Search** and **Git**. **Compile** is at the top right
of the editor. The bar along the bottom shows the branch, the number of problems (click for the list), the
compile time and the cursor's line. It also has the switch for live compile. The bar along the top has buttons
at its two ends that hide the side panel (Ctrl+B) and the PDF, and in between the project's folder, a search for
files (Ctrl+P), commands, shortcuts (F1) and settings (Ctrl+,). The engine and the PDF's side are in the
settings.

| | |
|---|---|
| Ctrl+S | Save and compile |
| Ctrl+P | Go to a file, with a preview; then `>` for commands, `@` for headings, `:` for a line |
| Ctrl+Shift+P | Find any command |
| Ctrl+= / Ctrl+- / Ctrl+0 | Bigger, smaller or usual text |
| Ctrl+Shift+T | Open the last closed tab again |
| Ctrl+Shift+F, Ctrl+Shift+H | Search or replace in all files |
| Ctrl+Alt+F | Search in the PDF |
| Ctrl+Shift+B, Ctrl+Shift+I | Bold, emphasised |
| Ctrl+Shift+M, Ctrl+Shift+E | Put a command or an environment around the selection |
| F2 | Rename the label or citation key at the cursor everywhere |
| F12 or Ctrl+click | Go to a label, reference or included file; Alt+Left goes back |
| Ctrl+J | Show the cursor's line in the PDF |
| Double-click or Ctrl+click the PDF | Go to its source |
| F8, Shift+F8 | Next and previous problem |
| Shift+Alt+F | Format the file: indentation and blank lines, without changing the PDF |
| Ctrl+. | Correct a misspelled word, once checking spelling is on in the settings |
| Ctrl+Space | Suggest commands, citations and labels |
| F1 | All shortcuts, and changing their keys |

Right-click the file list to add, rename or remove files; removed files go to the trash.
Drag the lines between panes to resize them; double-click one to reset it.

## Looks

The settings (Ctrl+,) have built-in themes, each for light and dark, and let you choose any installed font for the
interface and for the editor, with its size, line spacing and ligatures.

To make your own theme, choose **New theme from this one**. It creates a CSS file in
`~/.config/io.github.irvinavalos.meranti/themes/` and shows the folder. Edit the file in any editor; each save shows
in Meranti at once. The file lists the colours, and any other CSS works too. If your theme is only dark, add `color-scheme: dark;`. To share a theme, share the file.

The moon above the PDF shows its pages dark, in the theme's colours. Pictures keep their own colours, and the PDF
file itself doesn't change.

## New projects

Ctrl+Shift+N starts one from a template: homework (also for algebra, combinatorics and probability), lecture notes,
maths notes on a topic, a short paper or a blank page. Choose which snippets go with it. For a template of your own, save the open project as one
(Ctrl+Shift+P, "template"), take the preamble of any `.tex` file, or change a copy of a built-in one.

## Snippets

Type a snippet's name in a `.tex` file and press Tab: `cd` becomes a commutative diagram, `EE` an expected value.
They come in sets. Under **Settings > Snippets**, choose which are on in this project and which by default, and make
your own. If a snippet needs a package that the preamble doesn't load, Meranti adds it and tells you; it can ask first.

## Vim mode

Switch it on in the settings. `:w` saves and compiles, `:q` closes the tab (asking first about unsaved changes, also
for `:q!`), `:wq` does both, and `:e` opens a folder. While writing, Ctrl+B, Ctrl+O, Ctrl+W and others then do what they do in Vim;
Meranti's other shortcuts stay. The result pane of a merge keeps the ordinary keys.

## Git

The Git panel uses your own keys and logins. Tick files, or open one and tick single changes, then describe
them and commit (Ctrl+K, Ctrl+Enter). The branch name opens the list of branches; the arrows pull and push.

When a pull or merge conflicts, open each listed file to see your version, the result and their version side by side.
Changes that don't clash are already combined; choose yours, theirs or both for the rest, or edit the result.
You can abort at any time before finishing.

Hooks, filters and other programs that came with a project stay switched off until you allow them.

## LaTeX engines

- **Built-in** (Tectonic): downloads each package the first time it is used, then works offline.
  To prepare for working offline, download the common ones in the settings (about 80 MB).
- **TeX Live**: uses your installed `latexmk`. Put `% !TEX program = lualatex` (or `xelatex`)
  at the top of the main file to change program. Project `.latexmkrc` files are ignored,
  because they can run arbitrary code.

The built-in engine can't include some EPS images or typeset languages such as Korean with their usual packages;
use TeX Live for those. A document of hundreds of pages takes it
about a minute. Live compile is quicker, as it continues from the last build; the status bar says when references
may be out of date, and Compile brings them up to date.

The choice is stored per project in `meranti.toml` (Meranti was called Underleaf before; an `underleaf.toml` still works, and is renamed when a setting changes). Build output goes to `.meranti/`,
which git ignores automatically.

## Trying it out

With [just](https://just.systems):

    just try              # build, and open a copy of the sample `momentum`; run its script with F5
    just try algebra      # a course of homework, with a tour in its README; so are `combinatorics` and `stochastic`
    just fresh thesis     # the same, starting over
    just open ~/thesis    # a folder of your own
    just test             # the quick tests

The copies are in `~/.cache/meranti-samples` and keep your changes. `just` alone lists everything.

## Tests

    pnpm test
    cd src-tauri
    cargo test                        # quick
    cargo test -- --include-ignored   # also compiles samples and downloads the common packages

## Licence
[0BSD](LICENSE): do what you like with Meranti, its templates and its samples; you don't even have to mention it.
The tools, fonts and dictionaries that come with it have [licences of their own](src-tauri/licences/README.txt), and some, such as
Tectonic and texlab, are under the GPL. The app shows them under **Settings > About**.
