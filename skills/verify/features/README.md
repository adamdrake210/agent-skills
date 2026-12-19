# Feature map

One file per user-facing area. Each file answers, from the user's side: what the area does, how
to reach it, how to drive it with `control.mjs`, and what tends to mislead. To verify a change,
open only the files it touches. For a regression pass, walk the list from top to bottom.

Every file uses the same four sections: `Sub-features`, `How to get to it`, `Driving it`,
`Gotchas`. See [example-area.md](example-area.md) for the shape.

Baseline for every file, unless it says otherwise: `launch` has run, you are logged in as the
agent's test account, and `doctor` reports ready.

When a change alters what a file describes, update the file in the same PR. Use the project's
own domain terms (its `CONTEXT.md` or glossary, if it has one).

## Areas

- [example-area](example-area.md): replace with your first real area, e.g. `/settings`.

## Not mapped yet

Areas that exist but have no file. Add them as they get verified:

- ...
