# Underleaf
Offline desktop LaTeX IDE (Tauri 2: Rust + React/TS) with a built-in engine and, soon, IntelliJ-style git. Solo project; Linux/sway first, public release later.

## Read only when needed
- `docs/roadmap.md`: **status, next task, specs.** Read at the start of feature work.
- `docs/architecture.md`: file map, data flow, invariants. Read before changing unfamiliar code.
- `docs/decisions.md`: what was chosen, why, and tool quirks. Read before swapping a tool or debugging engines.
- `docs/design.md`: product and UI principles. Read before UI work.
- `docs/subagents.md`: when a subagent helps and how to brief it. Read before starting one.

## Commands
- UI typecheck + build: `pnpm build`
- Rust tests: `cd src-tauri && cargo test` (real compiles: `-- --include-ignored`)
- UI unit tests: `pnpm test`
- Debug app: `pnpm tauri build --debug --no-bundle`, then `src-tauri/target/debug/underleaf <folder>`
- Fresh clone: `pnpm install && pnpm fetch-tools`
- See and drive the real app: `tools/ui-test/ui` (start / restart / do / shot / log / stop). Never launch it on the user's screen.

## Rules
- UI calls Rust only through `src/api.ts`. Every path from the UI goes through `project::resolve`.
- Never lose user text: no overwriting, discarding or force-pushing without in-app confirmation.
- Opening or compiling a project must never run its code (no shell escape, no `.latexmkrc`). Its scripts run only on request, after the user allowed them for that project.
- Run external tools with argument arrays, never a shell string.
- Colours come from CSS variables: themes in `src/themes.ts` set them for light and dark, `src/styles.css` derives the rest.
- Stay on Tauri 2.x. Bundled biber stays at 2.17.

## Working style
- Small commits, one logical step each; each must build and pass tests. The history should let the user go back and branch off.
- Verify UI changes in the real app with a screenshot before calling them done. Copy samples to a temp folder first; the app writes into projects.
- After finishing a step, update `docs/roadmap.md` in the same commit. Update other docs only if they became wrong.
- Save tokens: filter build output (`| tail`, `| grep -E 'error|warning'`), read line ranges rather than whole files, take few screenshots.
- /tmp has a small quota: keep cargo target folders out of it.
