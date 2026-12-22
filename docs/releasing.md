# Release the pact

This how-to is the owner's: cutting a release of
`@mephistopheles4/the-pact` and putting it on npm. A release is a `vX.Y.Z`
tag and the npm package of the same version. Merging to `main` makes neither.
The package is only the [bootstrap](install.md#install-from-a-release): the
pact itself is cloned from the tag.

No session runs `npm publish`, `npm stage`, `git tag` or a tag deletion.
`release.yml` only stages, after you push the tag and approve the `npm`
environment. Every other step is yours.

<!-- toc -->

- [The settings a release relies on](#the-settings-a-release-relies-on)
- [How a version is chosen](#how-a-version-is-chosen)
- [Keep npm clean](#keep-npm-clean)
- [The first release, 1.1.0, by hand](#the-first-release-110-by-hand)
- [Each later release](#each-later-release)
- [Tag the release](#tag-the-release)
- [Finish the release](#finish-the-release)
- [If a run fails](#if-a-run-fails)
- [Remove the trusted publisher](#remove-the-trusted-publisher)
- [If a bad version is live](#if-a-bad-version-is-live)
- [Turn releases off](#turn-releases-off)

<!-- /toc -->

## The settings a release relies on

Check these before a release. None is in the repository's files.

| Setting | Value |
| --- | --- |
| Merging pull requests | a squash merge takes the pull request's title (`PR_TITLE`) |
| Ruleset `main` | requires a pull request with code owner review, and the `gate`, `gate-windows` and `pr-title` checks |
| Ruleset `tags: only the owner creates` | every tag, nothing excluded |
| Ruleset `tags: never move or delete` | every tag, no bypass |
| Actions | may create pull requests, for the release pull request. Turn this off before you ever drop code owner review |
| Environment `npm` | you as required reviewer, no admin bypass, deployment tags `v*` only, no secrets |
| npm package `@mephistopheles4/the-pact` | publishing needs 2FA and disallows tokens; its trusted publisher is this repository, `release.yml`, environment `npm`, staging only |

## How a version is chosen

Every pull request into `main` has a
[Conventional Commit title](agents/issue-tracker.md#linear), which
`pr-title` checks. After each merge, `release-please` opens or updates one
release pull request that moves the version in `package.json` and
`.release-please-manifest.json` and adds to `CHANGELOG.md`. Only you may mark
a breaking change with `!` or edit `release-please-config.json`, and only the
release pull request moves the version. It tags nothing and publishes no
GitHub release.

Since the last release, a `fix` or `deps` title moves the patch number, a
`feat` title the minor, and a `!` the major. Other types alone, such as `docs`
or `chore`, open no release.

## Keep npm clean

For every `npm` command that signs in:

1. Work in an empty folder outside every project. Check `npm prefix` names
   that folder and `npm config get registry` says `https://registry.npmjs.org/`.
2. `npm login`, with 2FA. Staged publishing needs npm 11.15.0 or later.
3. When you are done, `npm logout`, then check that `npm whoami` **fails**.

## The first release, 1.1.0, by hand

npm lets you set a trusted publisher only for a package that exists, so the
first version is published from your machine, without provenance. It can't be
taken back after npm's unpublish window, and your npm account's name and email
become public registry metadata.

1. Check the settings above, but for the npm package's row, and that your npm
   account's email is one you mean to make public.
2. Review the release pull request. Close and reopen it yourself: a pull
   request the workflow's token opens starts no checks. Merge it when green.
3. Clone at the merge commit, with line endings untouched, and pack:

   ```sh
   git clone -c core.autocrlf=false https://github.com/mephistopheles4/the-pact.git
   cd the-pact
   git checkout <merge commit>
   npm pack --ignore-scripts
   ```

   The tarball holds exactly `LICENSE`, `README.md`, `bin/pact.mjs` and
   `package.json`.
4. From an empty folder, as [above](#keep-npm-clean):
   `npm publish <full path to the .tgz> --access public --ignore-scripts`,
   then log out.
5. On npmjs.com, set the package's publishing access to require 2FA and
   disallow tokens.
6. [Tag the merge commit](#tag-the-release) as `v1.1.0`. `release.yml` runs and
   its `check` job refuses, since npm already has the version. That is
   expected.
7. [Publish the GitHub release and flip the label](#finish-the-release).
8. From an empty folder, check
   `npx @mephistopheles4/the-pact@latest --default --home <empty folder>` in a
   terminal: a `v1.1.0` dry run, then the question.

Before the next release, set the trusted publisher on npmjs.com, as the table
above has it. npm expires a new one that goes unused for two days, so set it
when you are ready to release.

## Each later release

1. Review the release pull request, close and reopen it, and merge it when
   green. Wait for `gate.yml` to pass on `main`.
2. [Tag the merge commit](#tag-the-release). `release.yml` runs.
3. Its `check` job verifies that you pushed the tag, that the commit is on
   `main` with a green `gate.yml`, that the tag matches both version files, that
   npm lacks the version and that the tarball holds the four files. Read its
   summary, then approve the `npm` environment. The `publish` job stages the
   tarball; nothing is installable yet.
4. Pack the same commit on your machine, as in step 3 of the first release.
5. From an empty folder, [signed in](#keep-npm-clean):

   ```sh
   npm stage list @mephistopheles4/the-pact
   npm stage view <stage id>
   npm stage download <stage id>
   ```

   Check that the download's SHA-256 is the run's `tarball_sha256` and that its
   files match your local pack's: unpack both, or install each into its own
   empty folder with
   `npm install --ignore-scripts --allow-git=none --allow-remote=none <tarball>`
   and compare. On the first staged release, also check that the stage id alone,
   signed out, approves and downloads nothing. Then `npm stage approve <stage id>`, or
   `npm stage reject <stage id>`, and log out.
6. After the first release from the workflow, check its provenance: in an empty
   folder, `npm install --ignore-scripts @mephistopheles4/the-pact@X.Y.Z`, then
   `npm audit signatures`.
7. [Publish the GitHub release and flip the label](#finish-the-release).

Each staging run writes to Sigstore's public log for good, even if you then
reject it.

## Tag the release

From a clone of this repository, with `main` fetched:

```sh
git tag vX.Y.Z <merge commit>
git push origin vX.Y.Z
```

No tag can be moved or deleted afterwards.

## Finish the release

```sh
gh release create vX.Y.Z --verify-tag --title vX.Y.Z --notes "<the version's CHANGELOG.md section>"
gh label create "autorelease: tagged" -R mephistopheles4/the-pact  # once, if the repository lacks it
gh pr edit <release pr> -R mephistopheles4/the-pact --remove-label "autorelease: pending" --add-label "autorelease: tagged"
```

`release-please` reads the label to tell that the version is out. If you
missed it, flip it, then run the `release-please` workflow by hand.

## If a run fails

- **`check` refused.** Nothing was staged. Follow its `NEXT:` line, then
  re-run all jobs on the same tag. If the fix needs a commit, it goes out as a
  new version with a new tag.
- **`publish` failed before `npm stage publish`.** Nothing was staged: follow
  its `NEXT:` line and re-run all jobs on the same tag. The tarball is kept
  three days, so approve the environment within them.
- **`publish` failed after it reached `npm stage publish`, the staged entry
  expired, or your comparison did not match.** Never re-run that tag. Signed
  in, run `npm stage list @mephistopheles4/the-pact`, reject the entry, log
  out, and release a new version.
- **A staged entry you did not expect.** Signed in, reject it, then
  [remove the trusted publisher](#remove-the-trusted-publisher) and log out.

## Remove the trusted publisher

[Signed in](#keep-npm-clean):

```sh
npm trust list @mephistopheles4/the-pact
npm trust revoke @mephistopheles4/the-pact --id <trust id>
```

Then log out.

## If a bad version is live

Signed in, `npm deprecate` it, or `npm unpublish` it while npm's window
allows, and log out. Then release a fix as a new version. The tag stays.

## Turn releases off

1. To revert the `pr-title` workflow, first take `pr-title` out of the `main`
   ruleset's required checks, or nothing can merge, and turn off Actions'
   permission to create pull requests.
2. To stop publishing from the workflow,
   [remove the trusted publisher](#remove-the-trusted-publisher) and the `npm`
   environment.

A clone install and [rollback](install.md#roll-back-to-an-older-version) need
neither.
