# Meranti
Offline desktop LaTeX IDE (Tauri 2: Rust + React/TS) with a built-in engine and IntelliJ-style git. Solo project; Linux/sway first, public release later. It was called Underleaf until Dec 2026.

## Read only when needed, and only the part needed
- `docs/roadmap.md`: what is open. At the start of feature work.
- `docs/map.md`: which file does what. **Grep it, don't read it.**
- `docs/architecture.md`: data flow and invariants, by section. Before changing saving, git, merging or compiling.
- `docs/decisions.md`: why, and quirks of each tool, by section. Before swapping or debugging that tool.
- `docs/design.md`: before UI work.
- `docs/subagents.md`: before starting a subagent.
- `docs/packaging.md`: before a release, or changing a bundled tool.

## Commands
- `just test`: types, unit tests, Rust tests, docs. `just test-all`: real compiles too. Both only print what fails.
- `just build`: the debug app, `src-tauri/target/debug/meranti <folder>`. Stop the test app first, or the build fails.
- `tools/ui-test/ui`: see and drive the real app (start / restart / do / shot / log / stop). Never launch it on the user's screen.
- Fresh clone: `pnpm install && pnpm fetch-tools`.

## Rules
- UI calls Rust only through `src/api.ts`. Every path from the UI goes through `project::resolve`.
- Never lose user text: no overwriting, discarding or force-pushing without in-app confirmation.
- Opening or compiling a project must never run its code (no shell escape, no `.latexmkrc`). Its scripts run only on request, after the user allowed them for that project.
- Run external tools with argument arrays, never a shell string; the user's own through `outside::command`.
- Colours come from CSS variables: `src/themes.ts` sets them, `src/styles.css` derives the rest.
- Stay on Tauri 2.x. Bundled biber stays at 2.17.

## Working style
- Small commits, one logical step each; each builds and passes tests.
- Test everything a change touches before calling it done, in the real app too, on a copy of a sample. Set up what a test lacks (a server, a key, papers) rather than reporting it as untested.
- **Before calling a feature done, ask what is missing:** does it have what its siblings have (import, defaults)? What does a new user meet?
- **Upkeep, with every feature:** update the docs it made wrong, delete what is done or stale from them, and keep them within the limits in `scripts/check-docs.sh`. Shorten instead of raising a limit. History belongs in commit messages.
- Save tokens: filter output, read ranges, put several screenshots on one sheet.
- /tmp has a small quota: keep cargo target folders out of it.
