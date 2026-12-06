# Spec: retire the cloud setup for now

Status: built in PR 786 (Standard tier, `PACT-191`). Counts once on `main`.

- **Business driver:** the owner's ask, "can we retire cloud setup for now?
  it's not working and we keep maintaining it". Cloud sessions are already out
  of the owner's scope, yet every change to the pact text regenerates
  `cloud-sessions/`, keeps its gate tests passing and asks for a re-paste.
- **Trade-off:** maintainability (no generator, no 45 cloud tests, no re-paste
  after each pact change) against availability of a cloud session that starts
  with the pact installed. The owner's ask decides it: the setup goes. A cloud
  session that still runs keeps its behaviour rules (S4), so it is held by
  rules, only not set up with the pact. Where nothing else decides, lean to
  what is cheaper to reverse: everything removed comes back with one revert
  (S7).

<!-- toc -->

- [S1 Objective](#s1-objective)
- [S2 What goes](#s2-what-goes)
- [S3 What the removal forces elsewhere](#s3-what-the-removal-forces-elsewhere)
- [S4 What stays](#s4-what-stays)
- [S5 Docs and the threat model](#s5-docs-and-the-threat-model)
- [S6 Decision records and specs](#s6-decision-records-and-specs)
- [S7 How "for now" is recorded, and how it comes back](#s7-how-for-now-is-recorded-and-how-it-comes-back)
- [S8 What the owner does by hand](#s8-what-the-owner-does-by-hand)
- [S9 Target environment, order and stop conditions](#s9-target-environment-order-and-stop-conditions)
- [S10 Acceptance claims](#s10-acceptance-claims)
- [S11 Rollback](#s11-rollback)

<!-- /toc -->

## S1 Objective

Stop generating, testing and maintaining the pact's copy for Claude Code cloud
sessions, in one PR, without losing any rule about what a cloud session may do,
and record the retirement so the setup can come back by one revert.

Out of scope: the `skills` configuration key (S4.3), the CI and athanor
images' packages (S4.4), `docs/toc.mjs` (S4.5), and dated logs, which are
history.

## S2 What goes

Delete, in one commit:

1. The whole `cloud-sessions/` folder: `gen.mjs`; its outputs
   `CLAUDE.cloud.md`, `cloud-setup.sh`, `cloud-setup-wrapper.sh`; its templates
   `tpl-setup-head.sh`, `tpl-setup-tail.sh`, `tpl-config-head.sh`,
   `tpl-config-tail.sh`; its drivers `test-driver.sh`,
   `test-driver-wrapper.sh`; and `keys/` (`README.md`, `mise-minisign.pub`,
   `node-release-keys.kbx`), which only the cloud setup's Node pin uses.
2. `gate/tests/cloud-sessions.test.mjs` (45 tests from 41 test calls, two of them loops), which exists only for that
   folder. Deleting it removes checks, so this spec is the spec change
   AGENTS.md asks for.
3. The three skip lines that name that test file:
   `gate/tests/macos-skips.txt` (the `bash -n` line) and
   `gate/tests/windows-skips.txt` (the `bash -n` line and the `#482 C10`
   line).

## S3 What the removal forces elsewhere

1. **`gate/tests/compact-hook.test.mjs`, the `#482` parity test:** drop the
   `cloud-sessions/gen.mjs` import and its `CLOUD_COMPACT_WINDOW` assertion,
   and drop "and the cloud generator" from the test's name. Every other
   assertion in it stays, so the renderer and the installer are still held
   equal. This is a change to a gate test: the QA pair reads it at Test.
2. **`typecheck/baseline.json`:** remove the `cloud-sessions/gen.mjs` entry
   (`TS2339` 2, `TS2554` 1). The check fails on a count that falls, so this is
   the edit it asks for; no other count changes. Run `node typecheck/check.mjs`
   on the host after.
3. **`AGENTS.md`:** remove `cloud-sessions/` from the Read closely list, and
   change "as for `cloud-sessions/`" in the `.claude/` bullet to name the
   folder it now compares to (the gate's code). Keep "cloud sessions included"
   and "cloud sessions load `.claude/` only": those describe what a cloud
   session loads, which holds whatever sets it up. AGENTS.md's "In the same
   change" section names no cloud step at the base (the regenerate step lives
   in `docs/agents/install.md`, S5.1); if a merged PR has added one by build
   time, it goes too, and C2's grep covers it.
4. **Scriptorium's user-facing text,** edited in the page script's source,
   `builder/scriptorium.mjs`, which PR 782 makes the source and
   `node builder/build.mjs` copies into `builder/scriptorium.html`. PR 782
   touches the same file, so it merges first, and this edit follows it. The auto-compact
   annotation's "The cloud setup always uses ..." sentence goes; the skills
   row's "for the cloud setup to fetch at their commits" and the check
   callout's "that the cloud setup will fetch from #183 T4b on" say instead
   that nothing fetches the sources while the cloud setup is retired. The
   matching assertion in `gate/tests/builder-page.test.mjs` (the `Check ·
   skills` line) changes with it, a test edited, not added. Code comments in
   the page script and `builder/parts.mjs` stay (S4.2). Then run
   `node builder/build.mjs` to carry the edit into `builder/scriptorium.html`.

## S4 What stays

1. **Every rule about what a cloud session may do,** word for word:
   `docs/agents/issue-tracker.md` ("A cloud session never posts to Linear" and
   the opening line of its Linear section); `pact/review.md` (the coverage
   hint's "not a cloud session", step 2's sandbox placement and "Never ask it
   ... in a cloud session"); `pact/review-diagrams.md`; `CONTEXT.md`'s cloud
   session terms; `docs/agents/gate-tests.md`'s "silently in cloud sessions";
   the refusals in `pact/tools/gh-app.mjs`, `signet.mjs` and `coverage.mjs`;
   and the threat model's cloud-session lines (S5.3). So `pact/` is not edited:
   no `builder/default-config.mjs` run is owed.
2. **The gate modules `gen.mjs` imported** (`render-core`, `seam-a-core`,
   `harness-render`, `harnesses`, `shared`): a home install uses them all.
   Their comments that mention the cloud copy stay, as do such comments in
   `builder/`; they are code comments, not agent-facing docs, and go with the
   next change to those lines.
3. **The `skills` configuration key,** its checks in the builder and the
   renderer, and the installer's dry-run line "fetched only by the cloud
   setup" (`gate/install-core.mjs`, asserted by three tests). The key is a
   stable config interface (Compatibility) and nothing fetched it before (its
   fetcher, #183 T4b, never shipped). The dry-run line now reads as if
   something fetches; rewording it is gate code plus three test edits, so it
   is left as an owner note with retiring the key (S10's notes).
4. **The CI and athanor images,** including `jq`, which
   `docs/agents/gate-tests.md` says is there "for the cloud setup's settings
   merge". Changing an image is its own change; the doc's parenthetical goes
   (S5.1) and the package is named in the record as a follow-up note.
5. **`docs/toc.mjs`'s `EXCLUDED` entry** for `cloud-sessions/CLAUDE.cloud.md`.
   It names a file that no longer exists and so excludes nothing; changing
   `docs/toc.mjs` would mark every vendoring repo as behind for no behaviour
   change.

## S5 Docs and the threat model

The agent-facing docs say what holds now (AGENTS.md). Each edit below removes
or rewords text about the generated copy or its setup; text about cloud
session behaviour stays (S4.1).

1. **Agent-facing docs:**
   - `docs/agents/install.md`: delete the "The cloud copy is generated" bullet;
     drop "or the cloud copy" from the opening "Read this before" line; drop
     "the cloud copy adds neither" from the deny-rules bullet, leaving what the
     install adds.
   - `docs/agents/gate-tests.md`: drop the `cloud-sessions.test.mjs` item from
     the list of tests that guard something closely, and the "(for the cloud
     setup's settings merge)" parenthetical.
   - `docs/README.md`: drop "or the cloud copy" from `agents/install.md`'s row.
   - `docs/reference.md` and `README.md`: delete the `cloud-sessions/` folder
     row.
   - `docs/install.md`: delete "The cloud." bullet of the auto-compact section
     and "and every cloud session" from its opening; reword the skills-key
     paragraph to say nothing fetches the sources while the cloud setup is
     retired (ADR 0191); remove any other step that runs `gen.mjs` or re-pastes
     the wrapper.
   - `docs/cleaner.md` ("The cloud copy doesn't install it") and
     `docs/agent-identity.md` ("Left alone. Your terminal and the cloud copy"):
     drop the cloud copy. Keep `agent-identity.md`'s "A Claude Code cloud
     session keeps no key", which is behaviour.
   - `CONTEXT.md`'s "Skill source": "for the cloud setup to fetch" becomes
     "which nothing fetches while the cloud setup is retired".
   - Before the PR, `git grep -n -i "cloud copy\|cloud setup\|cloud-sessions\|CLAUDE.cloud"`
     over every agent-facing doc AGENTS.md lists, `README.md`,
     `docs/install.md`, `docs/cleaner.md`, `docs/agent-identity.md` and
     `CONTEXT.md` returns only the lines S4 keeps and the retirement's own
     text (the ones that say the setup is retired, or name ADR 0191).
2. **`docs/rule-reasons.md`:** no rule in the rules file changes, and it names
   no cloud copy, so nothing is owed.
3. **The threat model** (`docs/threat-model.md` and `docs/threat-entries.json`
   together, in step): remove "the cloud setup's upstream pins" from the assets
   list, the "Upstream pins" residual's cloud-setup clause, and "the cloud
   setup's pins" from "What you install and CI run", since nothing installs
   them now. Keep every line about cloud sessions, their sandbox and messages
   to them. Removing an asset that no longer exists is a change to the scope:
   it is logged as a checkpoint in the record, not a stop. `gate/tests/threat-entries.test.mjs`
   and `gate/tests/coverage.test.mjs` hold the two files in step; run them
   through the `changed` tier.

## S6 Decision records and specs

1. **A new ADR, 0191 "The cloud setup is retired for now",** (or the next free
   number at build time) with an index line in `docs/adr/README.md`. It holds:
   the owner's reason; what went (S2); what stays and why (S4); the last
   commit that held `cloud-sessions/` (S7); how to bring it back (S7).
2. **The ADRs mainly about the cloud setup,** 0038 (the generated copy), 0088
   (the pinned Node) and 0091 (pinned third-party code), are superseded
   by 0191, and 0094 in part (its rule that the cloud setup fetches skill
   sources). Each is handled by the rule for a changed decision as it stands on
   `main` at build time: today, a "Superseded by 0191" mark on the old ADR and
   its index line; if PR 732 has merged by then, its rule instead (move what
   still holds, delete the old ADR). ADRs that only mention the cloud setup in
   passing stay as they are.
3. **Specs:** the earlier specs that name `gen.mjs` or `cloud-sessions/` (0001,
   0002, 0007, 0010, 0011, 0014 to 0021, 0023, 0024, 0026) are not edited. This
   spec's line in `docs/spec/README.md` says it supersedes their cloud-setup
   parts.
4. **A dated log** in `docs/log/`, since the change deletes gate tests and
   edits one, ending in the Record list of the issue comments.

## S7 How "for now" is recorded, and how it comes back

- "For now" lives in ADR 0191's title and body. The ADR names the commit to
  restore without a hash, so nothing is owed after the merge: "the squash
  commit on `main` whose title starts `PACT-191:`", found with
  `git log --oneline --grep "^PACT-191:" origin/main`; its parent is the last
  commit that held `cloud-sessions/`. This repo squash-merges, so the search
  finds one commit; if it finds more, revert each, newest first.
- **To bring it back:** revert that commit on a branch, rerun
  `env -u NODE_OPTIONS node cloud-sessions/gen.mjs` (PowerShell:
  `$env:NODE_OPTIONS = $null; node cloud-sessions/gen.mjs`) so the copy matches
  the pact as it then stands, run the full suite, mark 0191 superseded by a new
  ADR, and have the owner paste the new wrapper into the cloud environment's
  setup field and check the first session's `pact cloud copy <marker>` line.
  The gate's code may have moved since; a revert that no longer applies is
  rebuilt from that commit by hand, as its own spec.
- No tracking issue is filed: the ADR is the record. The owner may file one.

## S8 What the owner does by hand

The pasted wrapper is self-contained: it carries the whole pact copy and its
pins inside it and reads nothing from `cloud-sessions/`. So the merge doesn't
stop it; until the field is cleared, each new cloud session still installs the
pact as it stood at the last paste, with its rules going stale. Clear it when
the PR merges, or before; clearing early is safe, since the setup is already
not working. In Claude Code's cloud environment settings for this repo:

1. Clear the setup script field, which holds the pasted
   `cloud-setup-wrapper.sh`. The setup reads no environment variable the owner
   set, so nothing else in the environment needs removing.
2. Optional: start one cloud session and check its setup log shows no
   `pact cloud copy` line, so the old script no longer runs.

A cloud session started after that has no pact installed: Claude Code loads
this repo's own `CLAUDE.md`, `AGENTS.md` and `.claude/`, and the behaviour
rules S4 keeps.

## S9 Target environment, order and stop conditions

- Windows host, PowerShell and Git Bash; Node 24 through mise; athanor 0.2.0 or
  later for local runs; CI's `gate`, `gate-macos` and `gate-windows` jobs for
  Test evidence.
- **Order:** wait for PR 784 and PR 782 to merge and for the owner's go; merge
  `main` into this branch as a new commit (no rebase, no force-push);
  `git grep -n "cloud-sessions"` again on that `main`, since another
  merged PR may have added a reference; then S2, S3, S5, S6, in that order,
  committing in slices.
- **Stop and report to the lead** if: PR 782 is closed unmerged (then the
  edit goes in `builder/scriptorium.html` as before, said to the lead first); a gate test other than
  those S2 and S3 name fails because a file is gone; `node typecheck/check.mjs`
  reports any change but the removed entry; or a doc line can't be sorted into
  "machinery" or "behaviour".
- Checks before the PR leaves draft: `athanor run` (full); `node
  typecheck/check.mjs`; `node docs/toc.mjs --check` (a doc crossing 100 lines
  or a heading change in one needs `node docs/toc.mjs`); `node
  builder/build.mjs --check` and `node builder/default-config.mjs --check`
  pass (`builder/default-config/` unchanged; the page script and page changed
  only as S3.4 says).

## S10 Acceptance claims

- **C1:** `cloud-sessions/` and `gate/tests/cloud-sessions.test.mjs` are gone
  on the PR's head, and no skip list names that test file.
- **C2:** `git grep -n "cloud-sessions/"` outside `docs/log/`, `docs/adr/`,
  `docs/spec/` and code comments returns only `docs/toc.mjs`'s `EXCLUDED`
  entry.
- **C3:** the `#482` parity test still asserts the renderer's and the
  installer's window and hook names agree, and fails if
  `core.AUTO_COMPACT_DEFAULT` differs from the renderer's default (seen by a
  one-off local edit, not committed).
- **C4:** `node typecheck/check.mjs` passes with only the `gen.mjs` entry
  removed from the baseline.
- **C5:** every rule S4.1 lists is present, word for word, on the PR's head
  (`git diff` shows no change to `pact/`, `docs/agents/issue-tracker.md`'s
  Linear section or `CONTEXT.md`'s cloud session terms).
- **C6:** the agent-facing docs, `README.md` and `docs/reference.md` hold no
  instruction to run `gen.mjs`, re-paste the wrapper or read `cloud-sessions/`
  (S5.1's grep).
- **C7:** the threat model's two files no longer name the cloud setup's pins,
  and keep every cloud-session line.
- **C8:** ADR 0191 is indexed, names the commit to restore by its title
  search (S7) and the way back; 0038, 0088 and 0091 carry the superseded mark (or are handled by
  PR 732's rule), and 0094 its in-part mark.
- **C9:** Scriptorium's page shows no text that the cloud setup uses a value
  or will fetch skill sources:
  `git grep -n -i "cloud setup" builder/scriptorium.mjs builder/scriptorium.html`
  returns only code comments and the embedded copies of pact files, and
  `node builder/build.mjs --check` passes.
- **C10:** CI's three jobs pass on the reviewed head; `Tests: +1 −45`, with the
  `#482` test and the builder-page `Check · skills` assertion edited, not cut, and one
  `#482` C5 row in `settings.test.mjs` added for the emptied hooks block that the
  deleted file alone planted (Test round 1, the lead's pick).

Notes for the owner, never built unasked: retire the `skills` key, and reword
the installer's dry-run line "fetched only by the cloud setup" (S4.3); drop `jq` from the test images if
nothing else uses it; the gate modules' comments that name the cloud copy.

## S11 Rollback

Before the owner clears the setup field, revert the PR on `main`: everything
returns as it was. After, revert the PR and follow S7's way back, the re-paste
included. No install changes `~/.claude/` or `~/.pact/` here: `pact/` is not
edited, so there is nothing to reinstall.
