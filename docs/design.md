# Design principles

## Product
- **Works without an account or a connection.** Anything needing the network says so and offers a way forward.
- **Works on first launch.** No LaTeX setup.
- **Your files stay yours.** Plain folders and plain git; no database or proprietary format.
- **Only LaTeX.** Not a general code editor; leave out features that don't serve writing LaTeX or its git workflow. Scripts are there to make a document's numbers and plots: they can be run, not developed in depth.
- **IntelliJ is the reference for git.** Commit, branch, merge and resolve without a terminal.

## Interface
- The document is the focus: quiet chrome, neutral greys, one accent colour (from the theme), no decoration.
- Modern and minimal: the editor and PDF are rounded panels on a quiet frame, which is lighter than they are in dark mode and darker in light mode. Separate things with space first, a line only where text would run together.
- A bar along the top has what concerns the window: the switches of the side panel and the PDF at its two ends, the project, finding a file, commands, shortcuts and settings. The side panel switches between Files, Search and Git at its foot; Compile is at the right end of the tabs, and coloured only while it runs or when the PDF is out of date; breadcrumbs below them say where the cursor is; the status bar has Vim's mode, the branch, problems, the cursor's position and live compile. Choices made once belong in the settings.
- The default fonts are bundled: Inter for the interface, JetBrains Mono for text, without joined letters. The few sizes, corners and spaces are listed at the top of `src/styles.css`; use those.
- Files on the left, editor and PDF sharing the rest.
- Icons are drawn in `src/Icon.tsx`, never text symbols. Hover, selection and the main button are neutral; the accent is for small signals: the cursor, focus, counts, unsaved changes.
- Keep the last good result visible (PDF, scroll position, zoom); never flash or blank on rebuild.
- Never interrupt typing with a dialog. Dialogs are for possible data loss, and their buttons name the action ("Discard changes", not "OK").
- Errors say what happened and what to do next, in plain words, with raw output one click away.
- Every action is reachable by keyboard, and every one without a row or button of its own by the palette; icon-only buttons need an `aria-label`.
- Follows the system light/dark setting, unless the user chose one.
- Looks are the user's choice: themes, fonts, sizes, row spacing, corners, animations (off at first) and outlined status bar buttons. A theme sets the variables in `src/themes.ts`; anything else gets its colour from those, never a fixed one. Built-in themes work in light and dark, and a test keeps their text readable (contrast of 4.5).
