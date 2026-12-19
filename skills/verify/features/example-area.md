# Settings

`/settings` is where a signed-in user changes their profile and notification preferences. Every
section saves on its own.

## Sub-features

- `profile`: name and email fields, `Save` disabled until something changes. Saving sends
  `PATCH /api/me` and shows a `Saved` toast.
- `notifications`: three switches. Each toggle saves immediately (`PUT /api/me/notifications`).
- `validation`: an invalid email shows `Enter a valid email` under the field and sends nothing.

## How to get to it

- The avatar menu → `Settings`.
- Directly at `/settings`; signed out, it redirects to `/login?next=/settings`.

## Driving it

```bash
node $C goto /settings
node $C network --clear
node $C fill --label Name 'Agent Tester'
node $C click --role button --name Save --pause 300
node $C network --bodies        # PATCH /api/me with {"name":"Agent Tester"}, 200
node $C text --role status      # "Saved"
node $C goto /settings          # reload: the field still reads "Agent Tester"
node $C screenshot settings/profile-saved.png
```

- **Validation.** `fill --label Email nope`, then `click --role button --name Save`.
  `network` shows no request; `text --text 'Enter a valid email'` prints one match.
- **Phone.** `viewport 390 844`, repeat, screenshot. The Save button stays above the fold.

## Gotchas

- **The page renders each section twice** (desktop and mobile layouts, one hidden by CSS).
  Matches return two results; use `--nth 0`.
- **The toast fades after 3 s.** Read it with `--pause 300`, not after a screenshot.
