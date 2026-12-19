# Smoke

The shortest proof the deploy is alive: the public page loads, a user can log in, every main
section renders, and the session survives a reload.

## Steps

1. `goto /` signed out. The page renders its main heading, and `network --failed` is empty.
2. Log in through the real form with the synthetic account. You land on the signed-in home.
3. Click each item in the main navigation. Each page renders its heading within 3 s, with no
   `CONSOLE:` errors.
4. `goto /` again (a full reload). You are still signed in.
5. Log out. You land on the public page.

## Pass

Every step rendered, no request failed with a 5xx, and no console errors.

## Allowed writes

None beyond the login session.

## Gotchas

- **CDN caching.** A stale page right after a deploy is a finding only if it outlasts the CDN's
  cache lifetime.
