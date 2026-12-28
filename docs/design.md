# Design principles

## Product
- **Works without an account or a connection.** Anything needing the network says so and offers a way forward.
- **Works on first launch.** No LaTeX setup.
- **Your files stay yours.** Plain folders and plain git; no database or proprietary format.
- **Only LaTeX.** Not a general code editor; leave out features that don't serve writing LaTeX or its git workflow.
- **IntelliJ is the reference for git.** Commit, branch, merge and resolve without a terminal.

## Interface
- The document is the focus: quiet chrome, neutral greys, one accent colour (green), no decoration.
- Modern and minimal: the editor and PDF are rounded panels on a quiet background. Separate things with space first, a line only where text would run together.
- An icon bar at the left edge switches the side panel; Compile is at the right end of the tabs; the status bar has only the branch, problems and live compile. Choices made once belong in the settings.
- Fonts are bundled, so it looks the same everywhere: Inter for the interface, JetBrains Mono for text, without joined letters. The few sizes, corners and spaces are listed at the top of `src/styles.css`; use those.
- Files on the left, editor and PDF sharing the rest.
- Icons are drawn in `src/Icon.tsx`, never text symbols. Hover and selection in lists are grey; green marks what is current or the main action.
- Keep the last good result visible (PDF, scroll position, zoom); never flash or blank on rebuild.
- Never interrupt typing with a dialog. Dialogs are for possible data loss, and their buttons name the action ("Discard changes", not "OK").
- Errors say what happened and what to do next, in plain words, with raw output one click away.
- Every action is reachable by keyboard; icon-only buttons need an `aria-label`.
- Follows the system light/dark setting, unless the user chose one.
