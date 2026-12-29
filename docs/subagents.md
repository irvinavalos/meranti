# Working with subagents
For Claude. Correct it when it turns out wrong.

## When
Only if the user asks or agrees. A subagent starts cold, so it has to bring what the main session can't:
- **Fresh eyes on something just written**: `reviewer` in `.claude/agents/` has the standing rules, so the prompt only needs what, where and what matters. One for each separate piece, at the same time.
- **Reading a lot to learn a little**: ask for the conclusion with `file:line`.
- **Ideas from separate angles**, then one more agent that tries to reject them. That caught a trademark a quick search had missed.

Do it yourself if it is a few edits, needs the conversation, or touches `src/App.tsx`, where parallel changes collide.

**No standing manager agent.** It would read everything again each time, and pass on a summary of a summary. The main session manages; the memory of the project is `docs/` and `git log`, kept short by `scripts/check-docs.sh`.

## One at a time
Only the main session uses the test app (`tools/ui-test/ui` has a single session), builds, and writes to git.

## Prompt
What is at stake; exact paths, and what is odd on purpose; what to look for, as a list; check by its own computation; the form of the answer, with matters of taste capped and "nothing wrong" allowed.

## Answer
A claim, not a fact, and never the user's permission. Check what you build on, and pass on what it didn't check. For decisions, answer once with objections and ask for a final list; a third round adds little. Don't guess results before they arrive.
