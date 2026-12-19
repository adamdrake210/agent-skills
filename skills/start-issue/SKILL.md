---
name: start-issue
description: Start a GitHub issue in its own git worktree - read it, check for collisions, claim it, then either grill the user on the open implementation decisions and get a plan approved (default), or run autonomously when the issue is clear-cut (--auto). Ends with verified changes and a report, before any commit. Use only when explicitly invoked as /start-issue.
argument-hint: '<issue number or URL> [--auto]'
disable-model-invocation: true
---

# Start an issue

Issue: `$ARGUMENTS`

Two modes, same build steps:

- **Grill (default)**: the *what* is clear but the *how* isn't. Three gates before any code:
  grill, plan, approve. Conversational, so it can't run in the background.
- **Auto (`--auto`)**: the issue is clear enough to act on without discussion. No questions and
  no approval gates, so it is safe to run in the background while other agents work other
  issues.

## 1. Read the issue

```bash
gh issue view <n> --json number,title,body,state,assignees,labels,comments
```

Take the title, description, acceptance criteria, assignees, labels, and any linked PRs or
sibling issues. Then explore the code the issue touches **before** asking anything or planning.

## 2. Check for collisions

```bash
git worktree list                        # what's already in flight
git log --oneline origin/<default> -15   # what just landed
gh pr list --state open --json number,title,headRefName
```

If another worktree or open PR targets the same area, carry that into the plan and the report.
Worktrees isolate files, not meaning: two clean merges can still be wrong together.

## 3. Is it actionable? (auto mode)

In auto mode, stop here and report back, **without claiming the issue or creating a worktree**,
if any of these hold:

- acceptance criteria are missing, or contradict the description
- the issue names behaviour you can't find in the code
- there are two or more reasonable implementations with materially different blast radius, and
  nothing in the issue picks one
- it depends on an unmerged PR or a sibling issue that hasn't landed

Say which applies and what the competing readings are, and recommend grill mode. A wrong
autonomous implementation costs more than the round trip. Checking before claiming matters,
because a claim tells everyone the issue is being worked on.

## 4. Claim it

```bash
gh issue edit <n> --add-assignee @me
```

If the repo uses a status label (`in progress` or similar, see `gh label list`), add it too. If
the issue is already assigned to someone else, **don't take it over**: stop, say who holds it,
and ask. Silently taking a teammate's issue creates exactly the confusion this step prevents.

## 5. Grill (grill mode)

Interview the user about the implementation decisions the issue leaves open.

- **If the codebase can answer a question, read the codebase instead of asking.** Bring the
  user only what lives in their head: product intent, which of two valid patterns they want,
  what's out of scope, how much backwards compatibility matters.
- Work down the decision tree one branch at a time, settling dependencies first.
- Give a recommended answer with every question. Don't present a neutral menu.
- Stop when the remaining unknowns wouldn't change what you write.

If the issue turns out to be obvious, say so and switch to auto mode rather than inventing
questions.

## 6. Plan (grill mode)

Write a plan naming the files to change and roughly what happens in each, the decisions settled
in step 5 (one line each), what is **out of scope**, the test strategy, and any collision risk
from step 2. Wait for approval. Don't create the worktree before the plan is approved.

If the plan is rejected and the work called off, offer to unassign the issue. Don't do it
silently; the user may want to keep it.

## 7. Create the worktree

```bash
.claude/skills/start-issue/scripts/new-worktree.sh <type>/<n>-<slug>
```

Use the path the skill is installed at. Run it from the main clone. It branches off the default
branch, copies `.env` files, installs dependencies from the lockfile, and finds a free port. Read
its summary: an env file seeded from `.env.example` usually means a dev server that won't work,
so tell the user.

Match the branch name to the repo's convention (`git branch -r`). **All further work happens in
the worktree.** Don't edit the main clone.

## 8. Implement

Follow the repo's `AGENTS.md` / `CLAUDE.md`. Routine choices (a name, which helper to reuse,
where a test goes) you make from the surrounding code. In auto mode, note each one for the
report's "assumptions" instead of narrating it. In grill mode, if the code contradicts something
settled in step 5, stop and raise it rather than quietly re-deciding.

## 9. Verify

Run the repo's typecheck, lint and tests. Know which of them touch shared state: an end-to-end
suite that reseeds a shared database is not safe to run while another agent is mid-run.

If users can see the change, drive it in the running app (the `verify` skill, if the repo has
one) and keep the evidence. If nothing visible changed, say so.

## 10. Stop and report

Don't commit, push or open a PR unless asked. Report:

- the issue claimed (or why not)
- worktree path, branch, port
- what changed and why
- check results, verbatim on failure
- what was driven in the app and where the evidence is, or why that was skipped
- assumptions and anything deferred
- collision risks from step 2

When the user is ready, hand off to `ship-pr`.

## Teardown, after merge

```bash
git worktree remove <path>
git worktree prune
```
