---
name: verify-prod
description: Drive the live site as a synthetic test account through one or more scripted flows, write a report, and file what is broken, confusing or slow as issues. Find, never fix. Use when explicitly invoked to check production after a deploy or on a schedule.
argument-hint: '[flow names, or "all"]'
disable-model-invocation: true
---

# Verify production

A **run** drives the live site as a **synthetic account** through one or more **flows** from
[flows/](flows/README.md). It ends with a **report**, and every **finding** filed in the issue
tracker. It catches what local verification can't: the deployed build, real environment
variables, real prices, queues, and content that only exists in production.

A run is a **find, never fix** job. It reads production and reports. It changes no code and
opens no PR.

The driver is the `verify` skill's `control.mjs`, launched against the live URL with no dev
server.

## Guardrails

These hold on every flow, whatever it says:

- **Only the synthetic account.** Its credentials come from the environment. Never print,
  paste or screenshot the password.
- **Payments stop at the checkout page.** A payment step is done when the provider's checkout
  has loaded with the right price. Leave it there.
- **The account stays as the flow left it.** Change a setting only when the flow says to. Never
  delete the account.
- **Metered features stay inside a budget.** Anything that costs money per use (AI calls, SMS,
  email sends) has a count in the flow's `Allowed writes`.
- **Three server errors in a row end the run.** The driver exits with code 3 and prints `STOP`.
  File one issue about it, then finish the report.

## Before a run

Set in the environment, or a gitignored `.env`:

| Variable | Value |
| -------- | ----- |
| `PROD_BASE_URL` | the live site |
| `PROD_SYNTHETIC_EMAIL` | the synthetic account |
| `PROD_SYNTHETIC_PASSWORD` | its password |

The synthetic account should be marked as such in analytics (a person property or an email
domain your test-account filter excludes), so runs don't pollute real metrics.

## Steps

1. **Launch and log in.**

   ```bash
   C=.claude/skills/verify/scripts/control.mjs
   node $C launch --url "$PROD_BASE_URL"   # prints the run id
   ```

   Log in through the real form with the synthetic account, then run `doctor`. If login fails,
   the account may be missing or locked: report that and stop.

2. **Drive each flow** asked for, in order. A flow lists its steps and its pass condition. For
   each step, record what you did and what the page showed, with a screenshot of every check
   (`screenshot <flow>/<step>.png`). Clear `network` and `console` before each flow and read
   `network --failed` and `console --errors` after it.

   Done when every step has a pass or a fail with evidence, or a guardrail stopped the run. A
   step you couldn't reach is a fail that names what blocked it.

3. **Write the report** to `report.md` in the run's evidence folder, `.verify/evidence/<run id>/`:

   ```markdown
   # verify-prod <run id>

   | Flow  | Result | Time | Findings |
   | ----- | ------ | ---- | -------- |
   | smoke | pass   | 48 s | none     |

   ## smoke

   - <step>: pass | fail - what happened, screenshot path, load time when over 3 s
   ```

4. **File the findings.** A finding is something a real user would hit:
   - **Bug**: broken. An error, a dead button, wrong data, a failed request a user caused, a
     console error on a page they use.
   - **Improvement**: confusing or slow. Copy that doesn't make sense, an unclear next step, a
     page that takes over 3 s to settle.

   For each, search the tracker for an open issue on the same thing first. If there is one,
   comment on it with this run's evidence; otherwise open one with a `bug` or `improvement`
   label, naming the flow, the URL, what you expected, what happened, the run id, and the
   screenshot. On GitHub that is `gh issue list --search` and `gh issue create`; another
   tracker works the same way through its CLI or connector.

   Done when every failed step links to an issue or a comment. A clean run files nothing.

5. **Clean up.** Log out, then `node $C cleanup`. Evidence stays. Reply with the report's table
   and the issue links.

## Gotchas

- **One driver instance per checkout.** `launch --url` refuses while a local verify instance
  runs in the same checkout; clean that up first or use another worktree.
- **Write flows to work from any account state.** The synthetic account carries whatever the
  last run left, unless the flow resets it.
- **Cap exploratory findings.** A free-roaming flow can file dozens of low-value issues. Five
  new issues per run keeps the tracker useful.
