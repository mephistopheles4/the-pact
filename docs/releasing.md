# Release the pact

This how-to is the owner's: cutting a release of the pact, and the one publish
of its launcher to npm. A release is a `vX.Y.Z` tag with its GitHub release;
merging the release pull request you approved makes both, and any other merge
makes neither. npm carries only the
[launcher](install.md#install-from-a-release), `bin/pact.mjs`, which clones the
newest release, or `main` with `--main`, from GitHub, so a normal release never touches npm.

No session runs `npm publish`, `git tag`, `gh release create`,
`gh release edit` or a tag deletion. The workflow makes the tag and the
release. `npm publish`, and any edit or deletion, is your step.

<!-- toc -->

- [The settings a release relies on](#the-settings-a-release-relies-on)
- [How a version is chosen](#how-a-version-is-chosen)
- [Each release](#each-release)
- [When no release appears](#when-no-release-appears)
- [The first npm publish](#the-first-npm-publish)
- [Publish the launcher](#publish-the-launcher)
- [Keep npm clean](#keep-npm-clean)
- [What the launcher relies on](#what-the-launcher-relies-on)
- [If a bad release is out](#if-a-bad-release-is-out)
- [Turn releases off](#turn-releases-off)

<!-- /toc -->

## The settings a release relies on

None is in the repository's files.

| Setting | Value |
| --- | --- |
| Merging pull requests | a squash merge takes the pull request's title (`PR_TITLE`) and no body (`BLANK`) |
| Ruleset `main` | requires a pull request with code owner review, and the `gate`, `gate-windows` and `pr-title` checks |
| Ruleset `tags: never move or delete` | every tag, no bypass |
| Actions | may create pull requests, for the release pull request. Turn this off before you ever drop code owner review |
| npm package `@mephistopheles4/the-pact` | publishing access: **Require two-factor authentication and disallow tokens**; no trusted publisher |

## How a version is chosen

Every pull request into `main` has a
[Conventional Commit title](agents/issue-tracker.md#linear), which
`pr-title` checks. After each merge, `release-please` opens or updates one
release pull request that moves the version in `package.json` and
`.release-please-manifest.json` and adds to `CHANGELOG.md`. Only you may mark
a breaking change with `!`, and only the release pull request moves the version.
The version and the changelog come from the commit messages, which a squash merge makes
of the title alone: `release-please-config.json` has `release-please` skip override text
in a pull request. The GitHub release repeats the release pull request's notes.

Since the last release, a `fix` or `deps` title moves the patch number, a
`feat` title the minor, and a `!` the major. Other types alone, such as `docs`
or `chore`, open no release.

## Each release

1. On the release pull request, select **Approve workflows to run** in the
   merge box: GitHub holds the checks of a pull request the workflow's token
   opens or updates.
2. Review it and approve it. Your approval is the sign-off: the merge sends the
   release out, with no other step.
3. Merge it when green. The `release-please` run on the merge commit makes the
   `vX.Y.Z` tag and the GitHub release, and moves the pull request's label to
   `autorelease: tagged`.
4. Check that the tag is there and names the merge commit. If a session merged
   for you, it checks and tells you.

`npx` installs the new release from then on. No tag can be moved or deleted, so
a release cannot be withdrawn.

## When no release appears

Read the `release-please` run on the merge commit, fix the cause, and re-run
it. Until the label has moved to `autorelease: tagged`, no next release pull
request opens.

## The first npm publish

`1.2.0` is the first version on npm. `v1.1.0` is out on GitHub only, because its
launcher has no `--main`. A later publish follows
[Publish the launcher](#publish-the-launcher).

These are the first publish's steps, all in one sitting. Before you merge that
release's pull request:

1. Check that your GitHub account signs in with a passkey or security key, and
   that you keep its recovery codes offline.
2. On the repository's page, choose **Watch**, **Custom**, **Releases**, so a
   release sends you an alert. Look into any that doesn't follow a release pull
   request you approved. It does not cover a tag pushed without a release, which
   `npx` takes too, so look at the tags page as well. It may not alert you to a
   release made from your own account unless your notification settings include
   your own updates.
3. Check the [settings](#the-settings-a-release-relies-on), but for the npm
   package's row, and that your npm account's email is one you mean to make
   public.

Then, in this order:

1. Make the release, as in [each release](#each-release).
2. [Publish the launcher to npm](#publish-the-launcher), once.
3. Right after, on npmjs.com, open the package's settings and set
   **Publishing access** to **Require two-factor authentication and disallow
   tokens**.
4. Make a folder that holds only an empty `.claude` folder; with no harness
   folder there is nothing to install, so no question. From an empty folder,
   in a terminal, check
   `npx @mephistopheles4/the-pact@latest --default --home <that folder>`: that
   release's dry run, then the question. Answer no. Run it once more with
   `--main` added: it says that main is untested, then asks. Answer no.

## Publish the launcher

The first publish can't be taken back after npm's unpublish window, and your
npm account's name and email become public registry metadata.

1. Clone, check out the release's commit by its full id (a branch can carry a
   tag's name), with line endings untouched, and pack:

   ```sh
   git clone -c core.autocrlf=false https://github.com/mephistopheles4/the-pact.git
   cd the-pact
   git checkout --detach <full id of the release's commit>
   npm pack --ignore-scripts
   ```

   The tarball holds exactly `LICENSE`, `README.md`, `bin/pact.mjs` and
   `package.json`.
2. From an empty folder, [signed in](#keep-npm-clean):
   `npm publish <full path to the .tgz> --access public --ignore-scripts`,
   then log out.

Publish again only when `bin/pact.mjs` or `package.json`'s published fields
change, or when the npm page should show a newer README. Publish from a
release newer than the last one on npm, since npm takes each version once.

## Keep npm clean

For every `npm` command that signs in:

1. Work in an empty folder outside every project. Check `npm prefix` names
   that folder and `npm config get registry` says `https://registry.npmjs.org/`.
2. `npm login`, with 2FA.
3. When you are done, `npm logout`, then check that `npm whoami` **fails**.

## What the launcher relies on

A copy on npm runs releases made long after it, so a release may add to this
list and never change it. A gate test holds it.

- `gates/install.mjs` takes `--release`, `--fetch`, `--home`, `--apply`,
  `--commit` and `--rendered-hash`.
- A release holds its install in `gates/`. In one with no `gates/`, such as
  1.1.0, the launcher runs `gate/install.mjs`.
- `gates/launch-builder.mjs` takes `--fetch` and `--home`, and runs the builder.
- A dry run ends in `RESULT: pass`, and an apply in `RESULT: pass` or
  `RESULT: refused`.
- The question is asked only when the dry run's last lines are the
  `Prompt: ready` line, the go-ahead line, the apply line and `RESULT: pass`,
  with a passed check, a clean tree and `Drift: 0` above them. Other output
  stays a dry run.
- For `--main`: without `--release`, `gates/install.mjs` runs as a checkout. Its
  dry run prints the `Prompt:` line too, and an apply line that starts
  `node gates/install.mjs` and names no release.

## If a bad release is out

Release a fix as a higher version: `npx` takes the highest tag, and deleting
the GitHub release leaves the tag. If no higher version is possible, turn off
the `tags: never move or delete` ruleset, delete the tag, and turn it on
again. If the launcher on npm is the bad part,
sign in and `npm deprecate` it, or `npm unpublish` it while npm's window
allows, then log out.

## Turn releases off

To revert the `pr-title` workflow, first take `pr-title` out of the `main`
ruleset's required checks, or nothing can merge, and turn off Actions'
permission to create pull requests. The tags that exist still install, through
`npx` and through a clone.
