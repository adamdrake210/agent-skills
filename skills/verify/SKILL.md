---
name: verify
description: Launch and drive a web app in a real Chromium, on a dev server and browser of its own per checkout, and capture proof that a change works the way a user sees it. Use before calling any UI change done, to reproduce a UI bug, or to screenshot and inspect live app state. The feature map in features/ says how to reach and drive each area.
---

# Verify a change in the running app

A change is done when you've watched it work, not when it typechecks. `scripts/control.mjs`
gives each checkout its own dev server and its own Chromium, on ports derived from the checkout
path, so it never touches the user's own dev server and two worktrees never collide. Every
command connects over CDP, does one thing and exits. The browser keeps its state between
commands.

```bash
C=.claude/skills/verify/scripts/control.mjs   # from the checkout root
node $C --help                                # the canonical command list
```

Shell state doesn't carry between tool calls, so set `C` in every Bash call that uses it.

## Set up once per repo

1. Copy this skill into the repo at `.claude/skills/verify/`.
2. `pnpm add -D playwright-core` (or npm/yarn). The driver uses the checkout's copy.
3. If the dev command isn't `pnpm dev --port {port}`, set `VERIFY_DEV_CMD` (`{port}` is
   substituted). `node $C --help` lists the other settings: port bases, browser path, ready
   path, hosts to block.
4. Add `.verify/` to `.gitignore`.
5. Start `features/README.md` from the template there, and add a file per area as you verify it.

## Launch

```bash
node $C launch            # headless; --headed to watch
node $C doctor            # exit 0 = ready to drive
node $C info              # ports, URLs, state, without starting anything
```

`doctor` is read-only. It checks the dev server's pid is alive, owns its port and runs from this
checkout, that CDP answers, that the app answers, and that the page paints frames. Log in the
way a user would, through the real form, with a test account kept for agents. Never drive as
a real person's account unless the user says to: your clicks change their data.

## Drive

Target flags are shared by `click`, `fill`, `wait`, `text`, `count`, `snapshot` and
`screenshot`. Prefer what a user perceives:

| Flag | Matches |
| ---- | ------- |
| `--role R --name N` | ARIA role and accessible name: `--role button --name Save` |
| `--placeholder P` | an input by placeholder |
| `--label L` | a form label |
| `--text T` | visible text; `--exact` for an exact match |
| `--testid X` | `[data-testid="X"]` |
| `--css C` | a CSS selector, only when nothing above fits |
| `--nth N` | one of several matches |

```bash
node $C goto /settings
node $C fill --label Email 'agent@example.test'
node $C click --role button --name Save --pause 300
node $C text --role status
node $C press Enter
node $C viewport 390 844      # phone; "viewport reset" for desktop
```

Acting commands wait up to 8 seconds for the network to go quiet. `--pause <ms>` waits first
(for animations), `--no-settle` acts immediately. `text` prints what is rendered, so text that
CSS uppercases prints in capitals, while `--text` and `--name` match the DOM text.

## Evidence

```bash
node $C screenshot settings/saved.png [--full] [--role R --name N]
node $C snapshot --out settings/form.aria.yml [--css main]
node $C network --clear            # before the action you want to attribute
node $C network [--failed] [--bodies [--full]]
node $C console [--errors]
```

Evidence goes under `.verify/evidence/`, which `cleanup` leaves alone. Network and console are
recorded only while a command runs.

What counts as proof:

- **Drive the real user path.** Click what a user clicks. Don't set app state, tokens or
  storage to fake the state you're meant to be proving.
- **Show the action and its result.** The request with its payload, the response with what the
  server decided, and the screen after. A good-looking screen alone isn't proof.
- **Check side effects survive.** Reload, or read the state back.
- **Drive the neighbours.** A change to a screen is proven once every other control on that
  screen has been used with the change in place. Controls that re-render the screen (modals
  closing, list updates) are where new pieces break.
- **Read the `CONSOLE:` report.** A command prints `CONSOLE:` on stderr when the page logged a
  warning or error while it ran. A drive is clean when none appeared, or each is explained.
- **Check the phone layout** when the change touches layout.
- **Name what you couldn't reach**, with the prerequisite that blocked it, and cover the
  closest path you could.

## The feature map

[features/README.md](features/README.md) indexes one file per user-facing area. Each says what
the area does, how a user reaches it, how to drive it with this driver, and what misleads. Open
only the files your change touches; walk the whole list for a regression pass. When a change
alters what a file describes, update the file in the same PR. A map that drifts from the app is
worse than none.

## Cleanup

```bash
node $C cleanup
```

It stops only the pids recorded in `.verify/state.json`. Never kill by process name: the user's
own dev server and browser share those names.

## Gotchas

- **Worktrees** have no `.env` and no `node_modules` until you copy or install them.
- **Headless can't go below about 500 px by resizing the window.** `viewport` uses device
  emulation instead, which persists until `viewport reset`.
- **A sleeping Mac stops Chromium painting**, so `click` and `screenshot` time out while `eval`
  still answers. It looks like an app bug. `launch` holds the Mac awake with `caffeinate` on
  macOS; if `doctor`'s render check fails, wake the machine.
- **Screenshots can catch entry animations at frame 0.** Pause or wait for the element before
  capturing.
- **Analytics.** Headless Chromium's user agent marks it as a bot, and most analytics SDKs drop
  bot events before sending, so "no event arrived" proves nothing. Block analytics hosts with
  `VERIFY_BLOCK_HOSTS`, and to prove an event fires, wrap the SDK's capture function with
  `eval` and read what the app passed it.
- **Two dev servers in one checkout** can fight over generated files (route trees, type
  outputs). Verify from a worktree when the user's own server runs from this checkout.
