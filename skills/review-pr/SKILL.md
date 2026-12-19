---
name: review-pr
description: Review a GitHub pull request thoroughly, inferring the project's architecture and conventions from the codebase, tracing every changed contract beyond the diff, and posting one review with inline comments and suggestion blocks. Works across any language or framework. Use when asked to review a PR.
argument-hint: '[PR number, URL or branch]'
---

# Pull request review

Discover the project's stack and conventions from the codebase before you judge the diff. A
review measured against a theoretical ideal instead of the project's own patterns is noise.

Target: `$ARGUMENTS`

## Tools

Everything GitHub-side is `gh`. Check `gh auth status` before planning the review. If `gh` is
missing or unauthenticated, say so and stop: never review without the real diff.

Fetch each API response once and keep it. Re-fetching the same diff is the largest avoidable
cost in a review.

## Step 0: Discover project context

In parallel:

- `AGENTS.md` / `CLAUDE.md`, and a `CODING_STANDARDS.md` if there is one. These are the primary
  source of conventions.
- The manifest (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, ...) for language and
  key dependencies.
- The top-level layout, and two or three existing source files in the main module.

Derive the language and frameworks, the architectural patterns (layering, state management, API
access), naming, the testing approach, and which linters and formatters run, so you don't flag
what they already catch.

## Step 1: Get the PR

```bash
gh pr view <n> --json number,title,body,baseRefName,headRefName,headRefOid,files,additions,deletions
gh pr diff <n>
```

When the head commit is checked out locally with full history, read the diff per file instead:
`git diff --stat origin/<base>...HEAD`, then `git diff origin/<base>...HEAD -- <file>` as you go.

Keep `headRefOid` (the commit you are reviewing) and the hunk headers (`@@ -a,b +c,d @@`), so
you know exactly which lines exist in the diff and on which side.

## Step 2: Trace the change beyond the diff

Do this before writing any finding. The diff shows what changed; it doesn't show what *should*
have changed, and that gap is where the expensive bugs live.

For every function, type, constant, field or default whose signature or meaning the diff
changes:

1. **Find every reference in the repo** and count them.
2. **Put the count in the finding.** "5 call sites, 1 updated" is a checkable claim. A PR that
   says it unifies N things is making a claim you can verify, so verify it.
3. **Judge each site that wasn't updated** against the new contract. A site still relying on the
   old behaviour is blocking, not a nitpick.
4. **Look for siblings the diff didn't touch**: functions in the same name family. A
   "unification" that leaves two siblings disagreeing has a finding in it.
5. **Follow the value, not just the symbol.** Where a value is produced in one place and
   consumed in another, find the consumers of the value and compare them before and after: did
   these paths agree before this PR, and do they still? A consumer left on the old contract
   while its sibling moved is a regression this PR introduced, even though its file is
   untouched.

History answers "why is this here" faster than reading around it:

```bash
git log -S'<symbol>'                 # commits that added or removed it
git log -L<start>,<end>:<file>       # history of specific lines
git blame -L<start>,<end> -- <file>
```

Never conclude a refactor is complete from the diff alone.

## Step 3: Review

Record the file and the exact diff line for every finding; you anchor a comment there in step 4.

**Architecture.** What is wrong and where, why it breaks the project's established patterns, and
what it should look like instead, with code. Business logic in the wrong layer; external calls
bypassing an existing abstraction; state at the wrong scope; new public interfaces inconsistent
with existing ones; new coupling.

**Implementation.** File and line, the problem, the fix. Unsafe types or coercions; missing error
handling on async or IO; races and ordering assumptions; leaked resources; missing loading and
error states in UI; stale caches; language traps (mutable defaults, missing effect
dependencies); accessibility; injection, XSS, unvalidated input at a boundary.

**Tests.** The specific cases missing, which file they belong in, in the project's existing test
style.

Tag every finding:

- 🔴 **Blocking**: architectural violations, bugs that will reach production, security holes
- 🟡 **Medium**: code quality, missing error handling, test gaps
- 🟢 **Low**: preferences, small improvements, follow-ups

Note genuine strengths too, specifically: a tricky case handled well, thorough tests.

## Step 4: Post one review

Post every inline comment and the summary in a single review, so the author gets one
notification and the comments arrive together:

```bash
gh api repos/{owner}/{repo}/pulls/<n>/reviews --method POST --input ~/tmp/review.json
```

```json
{
  "commit_id": "<headRefOid>",
  "event": "COMMENT",
  "body": "<summary, below>",
  "comments": [
    { "path": "src/a.ts", "line": 42, "side": "RIGHT", "body": "🔴 ..." },
    { "path": "src/b.ts", "start_line": 10, "line": 13, "side": "RIGHT", "body": "🟡 ...\n\n```suggestion\n...\n```" }
  ]
}
```

- `side` is `RIGHT` for added or unchanged lines, `LEFT` for removed ones.
- **Only anchor to lines inside the diff hunks.** GitHub rejects the whole review if one comment
  points outside them. Take line numbers from the hunk headers, never guess.
- `event` is `COMMENT` unless the user asked you to approve or request changes. GitHub refuses
  `APPROVE` and `REQUEST_CHANGES` on your own PR.
- If the post fails on a position, move that finding into the summary's "Other notes" with its
  `file:line`, and post again. One bad anchor must not lose the review.

### Suggestion blocks

A ` ```suggestion ` block replaces exactly the lines the comment covers: `line` alone for one
line, `start_line` to `line` for a range. The block body must have the same number of lines as
that range, or applying it duplicates or deletes code. Count before posting. If the fix doesn't
map onto a clean range, describe it in prose instead.

### Summary body

```markdown
# Code review

**Verdict:** Approve ✅ | Request changes 🔄 | Comment 💬

## Summary
2-4 sentences: what the PR does and your overall assessment.

## Strengths
Specific things done well.

## Findings
N inline comments: 🔴 X blocking · 🟡 Y medium · 🟢 Z low

## Other notes
Findings that couldn't be anchored to a diff line, as `file:line` with the same depth. Omit if none.

## Before merge
- 🔴 ...

## Follow-ups
- 🟡 ...

Reviewed at `<headRefOid, 8 chars>` · files changed X · +A / -D
```

A clean PR gets the summary alone, with the strengths and an Approve verdict.

## Guidelines

- **Be specific.** Real paths, real lines, quoted code. "Add error handling" without a place
  and a shape is not a finding.
- **Don't nitpick what the linter enforces.** Spend the review on logic, architecture and
  correctness.
- **Match the project's patterns**, not your preferences.
- **Acknowledge good work** concretely.
