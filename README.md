# agent-skills

Skills I use to ship software with coding agents (Claude Code, and anything else that reads
[Agent Skills](https://agentskills.io)). They came out of daily use on my own products and at
work, and have been rewritten here to be project-agnostic.

They share one idea: **an agent's work isn't done when it compiles, it's done when there's
proof.** So the skills lean towards driving the real app, tracing a change beyond its diff,
watching CI to green, and fixing the environment when an agent struggles, not just the code.

## Skills

| Skill | What it does |
| ----- | ------------ |
| [`verify`](skills/verify/SKILL.md) | Launches the app on its own dev server and Chromium per checkout, drives it like a user, and captures evidence: screenshots, ARIA snapshots, network calls with payloads, console errors. Ships with a single-file driver on `playwright-core` ([`control.mjs`](skills/verify/scripts/control.mjs)) and a per-feature map template so agents know how to reach every area. |
| [`verify-prod`](skills/verify-prod/SKILL.md) | Drives the live site as a synthetic account through scripted flows, writes a report, and files what's broken, confusing or slow as issues. Find, never fix, with guardrails on payments, metered features and account state. |
| [`review-pr`](skills/review-pr/SKILL.md) | Reviews a GitHub PR against the project's own conventions. Traces every changed contract to all its call sites and value consumers, then posts one review with severity-tagged inline comments and correctly ranged suggestion blocks. |
| [`ship-pr`](skills/ship-pr/SKILL.md) | From "done coding" to "PR open and CI green": detects the starting state, proposes a commit plan, splits oversized diffs, opens the PR, watches checks and fixes failures, with hard stops around force-pushes and hooks. |
| [`start-issue`](skills/start-issue/SKILL.md) | Starts a GitHub issue in its own git worktree. Grill mode interviews you on the open decisions and gets a plan approved first; `--auto` runs unattended when the issue is clear-cut, and refuses when it isn't. |
| [`adr`](skills/adr/SKILL.md) | Writes architecture decision records that take a position: what broke, the options and why each lost, what's still unresolved, and how to supersede a record honestly. |
| [`retro`](skills/retro/SKILL.md) | A retrospective on an agent session. Finds the moments the agent struggled in the transcript and proposes environment fixes (a lint rule, a navigation pointer, a coding standard), never just a memory note. |
| [`tmux-tasks`](skills/tmux-tasks/SKILL.md) | Runs long commands and headless agent runs in tmux panes, so the conversation stays unblocked and you can watch or take over. |

### Agents

| Agent | What it does |
| ----- | ------------ |
| [`code-auditor`](agents/code-auditor.md) | A subagent that audits a codebase for smells, bugs and architecture problems and writes a file-by-file report. |

## Install

As a Claude Code plugin:

```
/plugin marketplace add adamdrake210/agent-skills
/plugin install adamdrake-skills@adamdrake-skills
```

Or copy single skills into a project's `.claude/skills/` (or `~/.claude/skills/` for every
project). `verify` is meant to live in the repo, since its feature map describes that repo's
app. See its [setup steps](skills/verify/SKILL.md#set-up-once-per-repo).

## How they fit together

```
start-issue ──► implement ──► verify ──► ship-pr ──► review-pr
                                │                        │
                                └──── retro ◄────────────┘
                                         │
                          (fix the environment, not the memory)
```

`verify-prod` runs after deploys or on a schedule; `adr` whenever a decision needs weighing up.

## License

MIT
