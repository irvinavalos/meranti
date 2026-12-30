# Using Meranti

The manual. To install Meranti, see the [front page](../README.md).

[The window](#the-window) · [Shortcuts](#shortcuts) · [Spelling](#spelling) · [Looks](#looks) · [New projects](#new-projects) ·
[Preambles](#preambles) · [Snippets](#snippets) · [Vim mode](#vim-mode) · [Git](#git) · [LaTeX engines](#latex-engines)

## The window

- **To open something**, choose a folder or a single file, drop it on the empty window, or start `meranti thesis.tex`.
  A file opens with the project it belongs to: the closest folder around it with a `meranti.toml` or, for a chapter, with the document.
- **Side panel**: its foot switches between **Files**, **Search** and **Git**.
- **Compile** is at the top right of the editor.
- **The bar along the top** has buttons at its two ends that hide the side panel (Ctrl+B) and the PDF. In
  between are the project's folder, a search for files (Ctrl+P), commands, shortcuts (F1) and settings
  (Ctrl+,).
- **The bar along the bottom** shows the branch, the number of problems (click for the list), the compile time
  and the cursor's line. It also has the switch for live compile.

The engine and the PDF's side are in the settings.

Right-click the file list to add, duplicate, rename or remove files; removed files go to the trash. Files dropped
on the list are copied to the project. Drag a file to another folder to move it. When a file is renamed or moved,
`\input`, `\includegraphics` and the like change with it. A picture dropped on the text also gets its LaTeX. Drag the lines
between panes to resize them; double-click one to reset it.

Paste cells from a spreadsheet or a web page, or BibTeX, and Meranti offers to make a LaTeX table of them, or to
put the entry in your bibliography and cite it.

## Shortcuts

F1 lists them all, and lets you change their keys or give some to a command that has none, such as pulling or
counting words. These are the ones to know first:

| Keys | What they do |
|---|---|
| Ctrl+S | Save and compile |
| Ctrl+P | Go to a file, with a preview; then `>` for commands, `@` for headings, `:` for a line |
| Ctrl+Shift+P | Find any command |
| Ctrl+= / Ctrl+- / Ctrl+0 | Bigger, smaller or usual text; the same for the PDF after a click on it, or Ctrl and the wheel |
| Ctrl+Alt+P | Open the PDF in your own viewer, for example to print it |
| Ctrl+Shift+T | Open the last closed tab again |
| Ctrl+Shift+F, Ctrl+Shift+H | Search or replace in all files |
| Ctrl+Alt+F | Search in the PDF |
| Ctrl+Shift+B, Ctrl+Shift+I | Bold, emphasised |
| Ctrl+Shift+M, Ctrl+Shift+E | Put a command or an environment around the selection |
| F2 | Rename the label or citation key at the cursor everywhere |
| F12 or Ctrl+click | Go to a label, reference or included file; Alt+Left goes back |
| Ctrl+J | Show the cursor's line in the PDF |
| Double-click or Ctrl+click the PDF | Go to its source |
| Click a link in the PDF | Follow it; Alt+Left goes back |
| F8, Shift+F8 | Next and previous problem |
| Shift+Alt+F | Format the file: indentation and blank lines, without changing the PDF |
| Ctrl+. | Correct a misspelled word |
| Ctrl+Space | Suggest commands, citations and labels |
| F1 | All shortcuts, and changing their keys |

## Spelling

Misspelled words are marked: right-click one, or press Ctrl+., to correct it or add it to your words. English knows the usual words of mathematics too. The language
is the one your document names with babel or polyglossia, or else your system's. You can choose another in the
settings, or in those of a project. If you used Meranti before 0.1.3, checking is off until you turn it on under
**Settings > Editor**.

## Looks

The settings (Ctrl+,) have built-in themes, each for light and dark. You can choose any installed font for the
interface and for the editor, and set the editor's text size, line spacing and ligatures.

Under **Settings > About** you can save all of it as a file, with your shortcuts, snippets, preambles, themes and
words, and load it on another computer. A single set of snippets or part of a preamble can be saved and added too.

To make your own theme, choose **New theme from this one**. It creates a CSS file in
`~/.config/io.github.irvinavalos.meranti/themes/` and shows the folder. Edit the file in any editor; each save
shows in Meranti at once. The file lists the colours, and any other CSS works too. If your theme is only dark,
add `color-scheme: dark;`. To share a theme, share the file.

Text in the PDF can be selected and copied, and each PDF opens where you left it.

The moon above the PDF shows its pages dark, in the theme's colours. Pictures keep their own colours, and the
PDF file itself doesn't change.

## New projects

Ctrl+Shift+N starts one from a template: homework (also for algebra, combinatorics and probability), lecture
notes, maths notes on a topic, a short paper or a blank page. Choose which snippets go with it.

<img src="images/templates.webp" alt="The dialog for a new project, with its list of templates" width="560">

For a template of your own, save the open project as one (Ctrl+Shift+P, "template"), take the preamble of any
`.tex` file, or change a copy of a built-in one.

## Preambles

Under **Settings > Preambles** are parts to build a preamble from, such as everyday maths, theorems, or links and
references. Tick one under **This project**, and Meranti puts it in the project's folder `preamble` and loads it in
the main file, in a place where it works with the other packages. The project also compiles without Meranti. If the
part would define something twice, Meranti asks first.

**Import from a file** makes a part of your own from the preamble of any `.tex` file, or from a simple `.sty` file.
**New part** starts an empty one, and Meranti's own can be copied and changed. Those ticked under **New projects**
are ticked when you start from a blank page.

A project keeps its own copy of a part. If the two differ, the settings offer to update the project's.

## Snippets

Type a snippet's name in a `.tex` file and press Tab: `cd` becomes a commutative diagram, `EE` an expected
value.

They come in sets. Under **Settings > Snippets**, choose which are on in this project and which by default,
and make your own. If a snippet needs a package that the preamble doesn't load, Meranti adds it and tells you;
it can ask first.

## Vim mode

Switch it on in the settings.

- `:w` saves and compiles.
- `:q` closes the tab, asking first about unsaved changes, also for `:q!`.
- `:wq` does both.
- `:e` opens a folder.

While writing, Ctrl+B, Ctrl+O, Ctrl+W and others then do what they do in Vim; Meranti's other shortcuts stay.
The result pane of a merge keeps the ordinary keys.

## Git

The Git panel uses your own keys and logins. Tick files, or open one and tick single changes, then describe
them and commit (Ctrl+K, Ctrl+Enter). The arrow beside a file discards its changes: it goes back to the last
commit, and your version to the trash. The branch name opens the list of branches; the arrows pull and push.

When a pull or merge conflicts, open each listed file to see your version, the result and their version side
by side. Changes that don't clash are already combined; choose yours, theirs or both for the rest, or edit the
result. You can abort at any time before finishing.

Hooks, filters and other programs that came with a project stay switched off until you allow them.

## LaTeX engines

- **Built-in** (Tectonic): downloads each package the first time it is used, then works offline. To prepare
  for working offline, download the common ones in the settings (about 80 MB).
- **TeX Live**: uses your installed `latexmk`. Put `% !TEX program = lualatex` (or `xelatex`) at the top of
  the main file to change program. Project `.latexmkrc` files are ignored, because they can run arbitrary
  code.

The built-in engine can't include some EPS images, or typeset Chinese, Japanese, Korean or Thai with their usual
packages; use TeX Live for those. A document of hundreds of pages takes it about a minute.

Live compile is quicker, as it continues from the last build. The status bar says when references may be out
of date, and Compile brings them up to date.

The choice of engine is stored per project in `meranti.toml`. (Meranti was called Underleaf before; an
`underleaf.toml` still works, and is renamed when a setting changes.) Build output goes to `.meranti/`, which
git ignores automatically.
