# Roadmap
Only what is open, and what was left out on purpose. What is done is in `git log`, and what the app can do in `docs/guide.md`.

## Status (Dec 2026)
All features planned for v1 are built, and it is released.

## Next
1. **What a QA round found missing** (Dec 2026), best value first:
   - A blank project opens with an error, as it has no text yet.
   - Open the PDF in the system's viewer, which also prints.
   - Open a single `.tex` file, also from a file manager.
   - Duplicate a file.
   - Zoom the PDF with Ctrl+wheel, and with the keys when it has the focus.
   - Say that a first compile is downloading packages.
   - Drop files other than pictures on the file list.
   - The spelling language from the system.
   - Discard the changes to a file.
   - The palette lacks comment, go to definition and next problem.

   After that: links and selecting text in the PDF; remembering its zoom and place; changing `\input` when a file is renamed, and moving files up; exporting settings and snippets; pasting tables and BibTeX; the manual and more keys within reach.
2. **Other desktops and distributions.** Tried only with sway: on Arch, and the AppImage with the files of Ubuntu 22.04 and Fedora 44. Not yet with GNOME, KDE, X11 or NVIDIA.
3. **The name.** No register of trademarks has been searched for Meranti.

## Later; ask before beginning
- Faster still: every pass rewrites the whole PDF, most of the time when figures are large (46 of 51 s in one thesis).
- Two files side by side; the app is built around one editor.
- Git: starting a rebase or a stash, finishing `git am`, amending, the history of one file.
- One outline across `\include`d files.
- Headings that stay at the top while scrolling, a focus mode, searching the settings, reordering or pinning tabs.

## Not in v1
Real-time collaboration, Word-like editing, comparing PDFs between commits, GitHub pull requests, macOS and Windows, AI features. For scripts: cells, a debugger, looking at variables, installing packages.
