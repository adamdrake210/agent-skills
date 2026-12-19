---
name: ship-pr
description: Take finished work from "done coding" to "PR open and CI green" on GitHub - commit plan, branch, push, pull request, then watch checks and fix failures. Handles every starting state (dirty main, feature branch with an open PR, unpushed commits, nothing to ship) and splits oversized diffs into separate PRs. Use when the user says "ship it", "push this up", "open a PR" or similar, once the work is complete.
allowed-tools:
  - Bash
  - Read
  - Edit
  - Grep
  - Glob
---

# Ship a PR

The task is not done until CI is green. Pushing is not shipping.

Don't invoke this mid-task or while the user is still iterating.

## Step 1: Detect the starting state

In parallel:

```bash
git status --porcelain
git branch --show-current
git rev-parse --abbrev-ref '@{u}' 2>/dev/null || echo no-upstream
git log @{u}..HEAD --oneline 2>/dev/null || git log --oneline -20
gh repo view --json defaultBranchRef -q .defaultBranchRef.name
gh pr list --head "$(git branch --show-current)" --state open --json number,url
```

| State | Dirty | On default branch | Unpushed commits | Open PR | Workflow |
| ----- | ----- | ----------------- | ---------------- | ------- | -------- |
| A | yes | yes | - | - | branch → commits → push → PR → CI |
| B | yes | no | - | yes | commits → push → CI |
| C | yes | no | - | no | commits → push → PR → CI |
| D | no | no | yes | yes | push → CI |
| E | no | no | yes | no | push → PR → CI |
| F | no | - | no | - | **Stop: nothing to ship. Never make an empty commit.** |

Say the state in one line before going on: "State C: dirty feature branch, no open PR."

**Check the branch is really yours.** Another agent or terminal may share this checkout and
have switched branches under you. Before any commit or push, confirm `git branch --show-current`
is the branch you expect and `git log origin/<default>..HEAD` holds only this work. Commits from
elsewhere in that log are a stop-and-ask, not something to push. For parallel work, a git
worktree per task avoids the problem.

In states B to E, ask whether the changes belong on the current branch, on a new branch cut from
it, or on a fresh branch from the default branch. Don't assume.

## Step 2: Find the issue

Look for an issue reference (`#123`, a GitHub issue URL, a tracker key like `ABC-123`) in the
conversation, the branch name, then the commit messages. Confirm it in one line if found;
otherwise ask whether to create one (`gh issue create`), go without, or wait for a link. Never
invent an issue number.

## Step 3: Plan the commits (states A to C)

```bash
git diff --stat
git diff
```

Group hunks by module, by conventional-commit type (`feat`, `fix`, `refactor`, `docs`, `chore`,
`test`, `style`), and by what must move together to keep the build green. Propose the plan:

```
1. feat: add rate-limit middleware
     src/middleware/rateLimit.ts, src/app.ts (wire-up only)
2. test: cover rate-limit edge cases
     src/middleware/rateLimit.test.ts
```

**Split into several PRs** when the diff is over about 500 changed lines, touches over 15 files,
or mixes unrelated concerns. Each PR gets its own branch off the default branch, so each merges
on its own.

**Version bump.** If the repo publishes or deploys off a version field (`package.json`,
`pyproject.toml`) and code changed but the version didn't, say so and offer a bump. It's a
warning, not a block.

Show the plan and wait for approval before staging anything.

## Step 4: Branch (state A, or a new branch chosen in step 1)

`<type>/<issue>-<slug>` or `<type>/<slug>`, matching the repo's convention in
`git branch -r`. Confirm the name, then `git switch -c <name>`.

## Step 5: Commit

```bash
git add <specific paths>      # never -A or .
git commit -m "<type>: <subject>"
```

- Imperative subject, 72 characters at most. Body wrapped at 72.
- Issue references go in the body or a trailer (`Refs: #123`), not in source comments.
- If `git config user.email` is unset, stop and ask. Don't set identity yourself.
- A failing pre-commit hook gets its root cause fixed. Never `--no-verify`.

## Step 6: Catch up with the default branch

```bash
git fetch origin <default>
git log --oneline HEAD..origin/<default>
```

If behind, offer to rebase. On conflict, stop and show it; never auto-resolve. If the branch was
already pushed, the rebase means the next push needs `--force-with-lease`: ask first, and never
use plain `--force`.

## Step 7: Push

```bash
git push -u origin HEAD
```

A rejected push you didn't expect is a stop-and-ask.

## Step 8: Open the PR (states A, C, E)

```bash
gh pr create --base <default> --title "<type>: <summary>" --body-file ~/tmp/pr-body.md
```

The body: what changed and why in a few bullets (intent, not a file list), how it was verified,
and `Closes #123` on its own line when there is an issue. Add `--draft` if the user said WIP.
Request a reviewer from `CODEOWNERS` when there is one, after confirming with the user.

Then check the PR holds exactly what you meant to ship:

```bash
gh pr view --json commits,files -q '.commits[].messageHeadline, .files[].path'
```

## Step 9: Watch CI

```bash
gh pr checks --watch --fail-fast
```

On failure, read the failing job's log (`gh run view <run-id> --log-failed`), fix the root cause,
commit as `fix: ...`, push, and watch again. Stop after two attempts on the same failure, or
straight away when the failure isn't yours to fix (infrastructure, missing secrets, a flaky test
that also fails on the default branch), and report what failed.

If the repo has no checks, say so: "no CI configured" is a result, not a pass.

## Step 10: Report

- PR URL and issue link (or "no issue")
- CI: green, failed (with the job), or none configured
- N commits, +A / -D lines

## Stop and ask

| Situation | Do |
| --------- | -- |
| Force-push would be needed | Ask. Only ever `--force-with-lease`. |
| Tempted to `git add -A` | Stage specific paths. |
| Hook failing | Fix the cause, never `--no-verify`. |
| Nothing to commit | Say so; no empty commit. |
| No issue found | Ask; never invent one. |
| Commits on the branch you didn't make | Stop before pushing. |
| "CI is probably fine" | Watch it. |
