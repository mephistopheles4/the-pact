# GitHub decides where the agent app works

PACT-304. The pact held the agent app to its owner's account: gh-app-auth's
config named that account, and the install and the poster checked it. GitHub
already decides where an app works, by where it is installed.

- **The apply writes gh-app-auth's config:** one entry for all of github.com,
  with no installation number. gh-app-auth then asks GitHub for the repository's
  installation on every call. Setup can't write that entry itself, since it
  always records a number.
- **Gone:** the account pattern's checks in the install and the poster, the
  check that the named account owns the app, and the account in Antigravity's
  grant for the app's `gh` form.
- **A check now warns:** the apply still reads GitHub as the app once, but a
  failure no longer stops it.
- **Stops working:** git as the app on a repository's wiki and on Git LFS, since
  GitHub knows no repository by those addresses.
- **Going back:** the apply keeps what setup wrote, and one command puts it
  back.

The lookup was tried with gh-app-auth 0.2.0's own binary against a stand-in for
GitHub, with a made-up app and key. The first apply with a real app is the first
live run.

## Record

- PACT-304: the owner's words, the plan, the review and the Test record.
