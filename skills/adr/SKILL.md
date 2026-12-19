---
name: adr
description: Write or revise an architecture decision record in docs/decisions/. Use when a structural decision needs weighing up rather than just doing, when an existing ADR needs an addendum or needs superseding, or when the user says "write this up as a decision record", "ADR", or "document why we chose this".
---

# Decision records

One file per structural decision that needed weighing up. Not a template to fill
in - a record of what broke, what the options were, what was chosen, and what is
still not fixed. If a reader cannot tell what would change their mind, the record
is not finished.

## Before writing

Get the facts first. A decision record asserts things flatly, so every assertion
has to be checked, not assumed.

- Read the existing files in `docs/decisions/` and match them. They are the spec.
- Verify the current state against the live source (repo, cloud console, PR), not
  against another doc or a handover note. Docs drift; that drift is what causes
  the rework these records exist to prevent.
- A clean `plan` or `apply` is not evidence that a thing works. Neither is a
  merged PR. Say what actually ran and was observed.
- If a fact cannot be checked from this repo, write that it cannot, and name who
  owns it.

## File and title

`docs/decisions/NNNN-short-kebab-slug.md`. Four digits, zero padded, next in
sequence, no gaps.

The slug is a shortened restatement of the title, five to seven words, all
lowercase. Do not mechanically kebab-case the title.

The H1 is the decision as a declarative claim, sentence case, prefixed with the
decimal number and a period. Never `ADR-0003:`.

```
# 3. Shared Services owns the cross-account DNS forward rule
```

A title that names a topic (`# 3. DNS forwarding`) is wrong. The title takes a
position.

## Header block

Immediately after the H1: a two-column table with an empty header row, three rows
in this order, then a `---` rule.

```
| | |
| --- | --- |
| Status | **Accepted** (2026-08-11) |
| Date | 2026-08-04 |
| Affects | `.github/workflows/ci.yml`, `modules/runner-cluster`, and a new bootstrap unit |

---
```

- **Status** - state word in bold, then the accepted date in parentheses, ISO.
  Revision history appends as a prose clause: `. Accepted 2026-08-11, revised 2026-08-18`.
- **Date** - ISO date the record was written. It differs from the accepted date,
  and that gap is information. Keep both.
- **Affects** - the concrete artefacts touched, paths and modules in backticks.
  May run to a full sentence to scope what is out of this repo's control.

## Sections

Only `## The problem` is fixed. Everything else is named for what it actually
says, so headings are often full clauses rather than nouns:

- `## Why the current mitigations are not the answer`
- `## Constraint that rules out the easy answer`
- `## What this resolves, and what it does not`
- `## What happens if this is not done`
  The decision section is worded to fit (`## Decided`, `## Decision`,
  `## The decision`). Where ownership crosses an account or team boundary, split
  into `## What this repo does` and `## What happens outside this repo` - the
  boundary is usually where the real risk lives.

An addendum is a dated heading with a claim, not a note: `## Addendum
(2026-08-18): B's handoff step was not actually safe`.

Order that works: problem, cost of the status quo, constraint, options,
decision, build-out status, what this does not resolve, consequences.

## Options

`### A.` through `### F.`, prose not bullets, two to eight lines each. Mark the
chosen one inline on the heading:

```
### C. A dedicated EC2 runner in the VPC, outside the cluster  <- recommended
```

Every option is rejected on a specific named ground. Never dismiss one.

- Include the tempting wrong answer and say why it is tempting: `Worth being
explicit about this one, because it is the obvious cheap answer and it looks
like it works.`
- Reject on scale where that is the honest reason: `Right answer at a much larger
scale than this.`
- Rejection can be wrong later. When it is, say so in the addendum rather than
  editing history: `see the addendum below for why that scoring missed the actual
deciding factor.`

## Prose style

**Bold lead-in, then plain explanation.** This is the load-bearing device. A
short bolded assertion ending in a period, then unbolded prose:

```
**A Helm self-upgrade deadlock.** `helm_release.ci_runner_*` with `wait = true`
cannot complete. Helm waits for the new runner pod to be Ready; the old runner
will not exit until its in-flight jobs finish.
```

Prose dominates. Bullets are for genuine inventories of resources or steps.
Numbered lists only for an implementation sequence, and each step carries the
reason for its position, so a reader cannot reorder it safely.

Tabulate the cost of the status quo rather than asserting it, then reuse the
count as a unit: `| Mitigation | What it costs |` followed by `Four traps that a
new person has to be told about, all of them downstream of one structural
decision.`

Sections end on a judgement, not a summary. One standalone short sentence:
`Only the rule's owner was wrong.`

Hard-wrap around 100 characters. Dashes are `-`, spaced ASCII hyphens. No em
dashes, no emoji.

## Voice

- No first-person singular. First-person plural only for ownership boundaries
  (`a rule we own`, `slower for us`). Otherwise the subject is the artefact or
  the actor.
- Present tense for mechanism, past for recorded events, present perfect for the
  not-yet-done.
- Flat assertion. No "we believe", "arguably", "it seems". State a judgement as a
  judgement: `Not worth the novelty budget here.`
- Hedge only on real epistemic gaps, and then name the gap: `almost certainly
resolves other private zones today - `corp.internal` at minimum, possibly
others`.
- Name unverified things as unverified, including who failed to check: `Nobody
checked what the Client VPN's current DNS configuration actually serves before
treating that swap as safe.` For anything outside the boundary: `not something
this repo can check`.
- Blockers get a bold label carrying the constraint: **`#82` cannot apply until
  `#3` has deployed.**
- Spell out silent failure. `There is no error, only queries that stop being
answered.`

## Evidence

Backtick everything concrete. Formats:

| Item                | Format                                                               |
| ------------------- | -------------------------------------------------------------------- |
| Dates, header       | ISO `2026-08-24`                                                     |
| Dates, prose        | `On 4 August`, year only to disambiguate                             |
| PR, this repo       | `#82`                                                                |
| PR, other repo      | `org/shared-services#16`                                             |
| Paths, modules      | `modules/network/resolver-forwarding.tf`                             |
| Terraform addresses | `aws_route53_resolver_rule.internal_apps_forward`, wildcards allowed |
| Settings and flags  | `wait = false`, `-lock-timeout=10m`                                  |
| AWS API actions     | `DeleteResolverRule`, exact PascalCase                               |
| Errors              | `ResourceInUseException`, verbatim                                   |
| Account IDs         | name then bare digits in parentheses                                 |
| Money               | `roughly $15-20/month`, marked as an estimate                        |

Failure modes get the API-level mechanism, not an abstract description:
`ResolverRuleId` is update-requires-replacement, CloudFormation creates the
replacement before deleting the original, and Route53 Resolver refuses two rules
for the same domain on one VPC, so the swap collides with itself.

Prove things with pasted output. Bold claim, unlabelled fenced block with the
`$` prompt line included, then one line of conclusion.

## What this does not resolve

Every record has this, as a heading or a bolded lead-in. `**Not addressed
here:** the EKS API server's own private zone doesn't get a matching rule.`

Consequences are bullets and include the ones that are worse, each with its
mechanism. Accepted downsides go in unsoftened: `Slower for us, consistent with
the other nine slices.`

Keep live status in the record - `## Build-out status`, done / blocked /
unstarted per step. Separate deploy from effect every time: applied is not the
same as fixed.

## Revising and superseding

Correct the record in place only for typos. Anything factual gets an addendum or
a new record.

**When a premise turns out to be wrong, that gets a first-class paragraph, not a
footnote.** Diagnose the cause:

```
**The premise was wrong, and it is worth knowing why.** ... Checking the name we
already had, rather than the project still serving it, is what cost the rework.
```

Superseding is recorded on both sides.

On the old record, Status row, the whole clause inside the bold, target is the
bare sibling filename:

```
| Status | **Superseded by [ADR 0003](0003-shared-services-owns-the-dns-forward-rule.md)** (2026-08-24). Accepted 2026-08-11, revised 2026-08-18 |
```

Then a blockquote between the table and the `---`, opening with a bold one-word
label. Say what survives, what changed, list in backticks the resources that no
longer exist, and end with a directive:

```
> **Superseded.** The shape of the fix survives: ... Read ADR 0003 first.
>
> One factual error in this document is worth naming, because it is what caused
> the rework:
```

On the new record: `| Status | **Accepted** (2026-08-24). Supersedes ADR 0002 |`,
plain and unlinked. Close it with a `## Status of ADR 0002` section that says
what of the old one still holds.

## Also update

A record that changes a stated fact means the sibling docs are now wrong. Update
`docs/architecture.md`, `docs/onboarding.md`, `docs/access.md`, `docs/runbooks.md`
and any migration guide in the same change. If you cannot check them all, say
which ones you did not check.
