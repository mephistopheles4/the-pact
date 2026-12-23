# A release waits as a draft until the owner publishes it, and one command installs main

PACT-393. Amends [ADR 0223](0223-releases-by-release-pr-and-a-launcher-published-once.md): the owner no longer writes the GitHub release by hand. How it works is in [Release the pact](../releasing.md#each-release).

## Decision

- **The workflow prepares the release.** When the release pull request merges, the `draft` job in `release-please.yml` waits for `gate.yml` to pass on the merge commit, then makes a draft GitHub release at that commit with that version's `CHANGELOG.md` section.
- **Only the owner lets it out.** A draft has no tag, and `npx` reads tags. Publishing the draft makes the `vX.Y.Z` tag, which the tag ruleset allows the owner alone.
- **The job accepts no draft but its own.** It refuses when a release or draft for the version is already there, unless it is one draft at this very commit.
- **`npx @mephistopheles4/the-pact@latest --main` installs main's newest commit.** It reuses the release path: one more flag in the launcher, and the installer prints its `Prompt:` line for a checkout too. It says that main is untested, and doesn't look at main's checks.
- **The first npm publish waits for the release that holds `--main`,** so npm needs one publish and not two.
- **No setting changes:** no rule, key or environment.

## Why

The owner asked why a release is not made automatically, then chose to keep the last step: "I want to be able to publish myself the stable version that I could ensure is stable for everybody".

They also wanted the latest main for themselves and for anyone who wants to test it, as "a single command", without "a lot of baggage and maintenance".

## What was weighed

- **The merge as the whole release, as in Grimoire.** Not taken: the workflow would need a stored key that gets past the tag ruleset, and the owner wanted the last look.
- **Publishing from the workflow with its own token.** Not possible: the tag ruleset refuses it.

- **A channel, a setting or an npm tag for main.** Not taken: each is one more thing to keep.
- **Checking main's gate in the launcher.** Not taken: it would call GitHub's API, with its limits and failures, to settle what the person asking for main has already accepted.

## What it costs

- **One click for each release,** and a check of the full commit id before it. Anyone with write access can edit a draft ([what to check](../releasing.md#what-to-check-in-the-draft)).
- **Nobody is told.** GitHub sends no alert for a draft, so whoever merges watches the run.
- **`--main` rests on main's ruleset,** not on a tag only the owner can create, and main's code runs before the question.
- **A full clone for `--main`:** 31 MB and 5 seconds when measured, against 15 MB and 1 for a release. The install needs the history to see that main is ahead of the last install.
- **Not shown here yet:** that the ruleset lets the workflow make the draft, and lets the owner publish one a workflow made. If either is wrong, no tag exists and the owner publishes by hand.
