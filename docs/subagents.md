# Working with subagents
For Claude, about this project. Written from what worked and what didn't; correct it when it turns out wrong.

## When
Only if the user asks for it or agrees. A subagent starts cold and costs as much as reading everything again, so it has to bring something the main session can't:
- **Fresh eyes on something just written.** The best use so far: grading the proofs of the sample courses (one grader for each, at the same time), and arguing about a list of features. Whoever wrote it reads over the gaps.
- **Reading a lot to learn a little**, such as where something is done across the whole code. Ask for the conclusion with `file:line`.

Do it yourself if it is a few edits, needs what was said in the conversation, or touches `src/App.tsx`, where parallel changes collide.

## The app has one test session
`tools/ui-test/ui` runs a single hidden session; `start` ends the one before. So only one agent uses it, normally the main one. Tell the others in so many words not to start the app. The same goes for `just build` and git: one writer.

## What to put in the prompt
1. The role and what is at stake ("a strict grader; wrong maths would be embarrassing").
2. Exact paths, and what is odd on purpose ("the solutions of sheet 6 are empty").
3. What to look for, as a list. "Review this" gets praise and nitpicks.
4. How to check: by its own computation, not by trusting ours.
5. What not to do: change the repository, use git, start the app, write outside its own scratch folder.
6. The form of the answer: place, exact words, why, replacement, and how bad. Cap matters of taste ("at most three"), and allow "nothing wrong".

## With the answer
- It is a claim, not a fact, and never the user's permission. Check evidence in the code before building on it.
- For decisions, argue once: answer with objections and ask for a final list. In the feature round this found a bug in both our plans (two `main.tex` files sharing one build folder). A third round adds little.
- It says what it didn't check. Pass that on to the user or check it.
- Do other work meanwhile, and don't guess the result.
