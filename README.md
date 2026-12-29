<img src="src-tauri/icons/128x128.png" alt="" width="72" align="right">

# Meranti

An offline desktop editor for LaTeX on Linux. It comes with a LaTeX engine and a Git panel, needs no account
and no setup, and your projects stay plain folders.

[Install](#install) · [Manual](docs/guide.md): shortcuts, themes, templates, preambles, snippets, Vim mode, git, LaTeX engines

![Meranti in a dark theme: LaTeX source on the left, and the compiled PDF beside it](docs/images/main.webp)

## What it does

- **Compiles without setup**, with a bundled engine, or with your own TeX Live. The bundled one downloads
  packages the first time they are used, then works offline.
- **Keeps the PDF beside the text.** Jump from a line to its place in the PDF and back. Live compile is
  optional.
- **Helps while you type**: suggestions for commands, citations and labels, snippets, and problems marked in
  the text.
- **Does git without a terminal.** Commit single changes, branch, push and pull, and settle merge conflicts
  side by side.
- **Runs nothing behind your back.** A project's scripts and git hooks stay off until you allow them.
- **Starts you off** with templates for homework, notes and short papers, or one of your own, and
  preambles to build from parts.
- **Looks the way you like**, with light and dark themes, or one you write. There is a Vim mode too.

| Committing a single change | A light theme |
|---|---|
| <img src="docs/images/git.webp" alt="The Git panel, with one change in a file ticked for the next commit" width="420"> | <img src="docs/images/light.webp" alt="The same project in a light theme" width="420"> |

## Install

For Linux on x86-64, from the [releases](https://github.com/irvinavalos/meranti/releases):

- **Most distributions**, from the age of Ubuntu 22.04 on: download the `.AppImage`, allow it to run
  (`chmod +x`), and open it. To update, download the new one.
- **Arch**, also to update (`paru -U` and `sudo pacman -U` do the same):

      curl -LO https://github.com/irvinavalos/meranti/releases/latest/download/meranti-x86_64.pkg.tar.zst
      yay -U meranti-x86_64.pkg.tar.zst

Then open a folder with your `.tex` files, or press Ctrl+Shift+N to start from a template.

The Git panel uses your installed `git`. For Chinese, Japanese, Korean or Thai, switch to your own TeX Live in
the settings; the bundled engine can't typeset them with their usual packages. **Settings > About** has a "Check for updates"
button; Meranti asks GitHub only when you press it.

Meranti is young (version 0.1.x). It has been tried mostly on Arch with sway, and not yet on GNOME, KDE or
NVIDIA.

## Build it

Needs [Rust](https://rustup.rs), Node.js with pnpm, and [Tauri's Linux
libraries](https://tauri.app/start/prerequisites/#linux).

    pnpm install
    pnpm fetch-tools     # downloads the bundled tools (once)
    pnpm tauri build --debug --no-bundle
    src-tauri/target/debug/meranti samples/article

The folder is optional. For work on Meranti itself, `pnpm tauri dev` reloads as you edit.
[docs/packaging.md](docs/packaging.md) tells how releases are made.

## Try the samples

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

[0BSD](LICENSE): do what you like with Meranti, its templates and its samples; you don't even have to mention
it. The tools, fonts and dictionaries that come with it have [licences of their
own](src-tauri/licences/README.txt), and some, such as Tectonic and texlab, are under the GPL. The app shows
them under **Settings > About**.
