---
name: retro
description: Conduct a retrospective on a coding session and propose changes to the agent's environment (checks, navigation pointers, coding standards, steering files) so the same struggle doesn't recur. Use when the user asks for a retro on a session.
disable-model-invocation: true
---

The user has asked for a **retrospective**. You are suggesting improvements to the coding agent's **environment** to improve future runs. You propose; nothing in the repo changes until the user picks a candidate.

## Steps

1. If a writing style guide for agent docs is installed (for example a `writing-for-agents` skill), load it. It is also the yardstick for judging the steering files you read, so load it even if you end up writing nothing.

2. Read the primary sources for the session the user specifies. If they don't specify one, default to the current session, which is still in your context window.
   - Past sessions are `.jsonl` transcripts under `~/.claude/projects/<cwd>/`, where `<cwd>` is the repo's absolute path with every `/`, `_` and `.` replaced by `-` (e.g. `/Users/me/code/my_repo` → `-Users-me-code-my-repo`). Newest by mtime is usually the one wanted. Worktree sessions sit in sibling folders suffixed `--claude-worktrees-<name>`. A session folder of the same id holds its `subagents/` and `tool-results/`.
   - Transcripts run to megabytes. Query them with `jq`/`grep` (user prompts, tool calls, tool errors) rather than reading them whole.
   - If the session drove the app, look for the screenshots and logs it left behind (the session's tool calls name the paths).

   Done when you can name the specific moments the agent struggled: a long search, a mistake, a retry, a missing fact, a correction from the user.

3. Map the repo's environment before judging it: the always-loaded steering (`AGENTS.md` / `CLAUDE.md` at the root and in subdirectories, the user's global `~/.claude/CLAUDE.md`, the auto-memory `MEMORY.md` and the files it points to), the existing **navigation pointers** (docs indexes, `docs/`, ADRs, `CONTEXT.md`, skills under `.claude/skills/`), the **guardrails** (pre-commit config, linter config, task-runner scripts in `package.json` / `Makefile` / `pyproject.toml`, CI config such as `.github/workflows/`), and whether a `CODING_STANDARDS.md` exists. Done when you can say, for each category in step 4, where the repo's current answer lives (or that it has none).

4. Look for candidates for improvement in these categories. Every candidate must trace to a moment from step 2; drop any you can't trace.

- **Navigation**: how easy was it for the agent to find the right files? Are there hidden dependencies between files? Would a **navigation pointer** make it easier? Extend one of the repo's existing pointers before adding a new index. _Use when_ the session took a long time to find a piece of information.
- **Automated checks**: are there automated checks that could catch errors the agent made? Linting, typing, tests, filesystem linters? Read the repo's own check commands first, so a check that already exists but sits unwired or silently broken is the finding, not a reinvention. Note where each guardrail fires (pre-commit, CI on the PR, nowhere) and how late that is. _Use when_ the agent made a mistake an automated check could have caught.
- **Coding standards**: should the **reviewer agent** be given a new rule to enforce? Should an existing rule be removed or clarified? Classify the violation first: a **mechanical** one (a fixed syntactic pattern, a banned API, an import shape, a file-location rule) gets a deterministic check, full stop: a lint rule, a test, or a CI job, whichever is cheapest. Default to building the check over writing the rule. Reserve `CODING_STANDARDS.md` for genuine **judgement calls** (cross-file consistency, "matches the surrounding style," the comment policy, anything no guardrail could ever substitute for). If `CODING_STANDARDS.md` does not exist, the first time a judgement-call rule turns up, propose creating it at the repo root along with the pointer that makes the reviewer (e.g. `/code-review`, `review-pr`) read it. _Use when_ the review missed a mistake.
- **Steering files**: are there instructions that should move to coding standards or automated checks instead? _Use when_ any always-loaded steering file is particularly large, or the session shows an instruction in it being ignored.
- **Tool economy**: did the agent make expensive tool calls that could be streamlined? Is there custom tooling that is particularly token-inefficient (browser/Playwright snapshots, verbose CLI output, large generated files read in full)? _Use when_ the agent made an expensive tool call.
- **No-ops**: look for instructions in steering files, skills and memory files that don't modify the agent's behavior. _Use when_ the steering files are large and unwieldy.
- **Information access**: look for opportunities to increase the agent's access to information: teeing dev-server or local service logs to a file, read-only access to observability, issue trackers, or production data. _Use when_ a crucial piece of information was not available to the agent.

5. Present these candidates to the user, in order of severity. For each: the moment in the session it traces to, the category, and the concrete change (file and wording, or the check to build). Then stop and wait for the user to pick.

## Reference

### Implementation vs Review

Remember that all work goes through two stages: implementation and review. The implementation agent has the most **context pressure**. They are responsible for exploration, writing code, debugging failures, and verifying the change.

The review agent has the least context pressure: it receives a diff, so no exploration needed. It often does not need to write code or debug.

This means that the review agent should be responsible for imposing coding standards, not the implementation agent.

### The environment, not memory

A retro changes the environment so a mistake can't recur: a check, a pointer, a standard. A memory entry records a fact about the user or the project; it is not a fix for a mistake the agent made, so it is never the proposed remedy for one.

### Files

- `AGENTS.md` / `CLAUDE.md`: pushed to the context window of every agent working in this repo. Use it incredibly sparingly, usually only for **navigation pointers** to other files.
- `CODING_STANDARDS.md`: read during review, not implementation. Add **navigation pointers** to docs if it grows past 1,000 lines.
- Docs (`docs/`, `CONTEXT.md`, ADRs): reference files, pointed to by other files. Look for an existing doc before writing a new one.
- Skills (`.claude/skills/`): use skills for docs (since their description goes into the agent's context window), or for user-invoked commands. Keep descriptions specific about when to use the skill.
