# Flows

One file per flow. A flow is a fixed route through the live site that a run drives as the
synthetic account, with a pass condition at the end. Every file uses the same sections:

- `Steps`: numbered, each one a thing a user does and what the page should show. Name the
  driver commands where the handle isn't obvious.
- `Pass`: the one condition that makes the flow green.
- `Allowed writes`: what the flow may change on the account, and how many metered uses it may
  spend. Anything not listed stays untouched.
- `Gotchas`: what misleads in production.

Reuse the local [feature files](../../verify/features/README.md) for how to reach and drive an
area. A flow says only what differs in production.

## Flows

- [smoke](smoke.md): landing page, log in, the main navigation, reload, log out.
- [exploratory](exploratory.md): about 20 minutes as a new user on a route the run picks.
