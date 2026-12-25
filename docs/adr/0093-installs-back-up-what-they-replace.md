# Installs back up what they replace

Since #272 every `--apply` to the Claude home folder first copies what it will replace into a dated backup under `~/.pact/backups/`, and refuses, changing nothing, if it can't. Undo is a documented copy-back from that backup. The install had no backup, and its undo steps rested on a copy the person was asked to make by hand.

## The backup

- **When.** After every check has passed and the review output is written, and before `CHECKS DONE`. So a backup that fails still ends in "Nothing was changed.", and the tests that a refused install wrote nothing hold. A backup after `CHECKS DONE` would break them, so the timing is forced, not chosen.
- **What.** A copy of each file on the plan's list of what the apply changes ([ADR 0242](0242-one-list-of-the-files-an-apply-changes.md)) that is there now, the agent-identity step's files and the install record included, each at its home-relative path, and `manifest.json`, written last. The manifest (`pact-backup-2`) lists each copy with its SHA-256 and size, and each path the apply adds, a `settings.json` or record it creates included, as `absent`, so a copy-back also removes them. A file only the agent-identity step writes, reached through a link, is left out, and the dry run says so.
- **Where.** `~/.pact/backups/<UTC time to the millisecond>Z-<short commit the apply installs>`, with a free suffix `-02` to `-99` when the name is taken; names sort by time. `.pact/backups` is a protected path, so no install record can make the install write or delete there.
- **Fail closed.** It builds in a staging folder made with an exclusive create, writes each file exclusively with fsync, and renames the folder into place. The links and the free name are checked once, at the start. On any failure it removes only what it made, by a walk that never follows a link, and refuses with "Nothing was changed."; if that removal fails, the refusal names the staging folder instead. A run that ends after `BACKUP STARTED` any other way, by a throw, a timeout, a crash or a signal, says the same in the runner and the bootstrap.
- **Modes.** The install sets none, on any OS: a backup takes the modes or the access list a new folder there gets. So another account on the machine may be able to read it, older contents of `settings.json` and keys rotated out of it included. That is accepted, since the machine is trusted ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). No claim is made that the folder is owner-only.

## Retention

After an apply verifies, and only then, the install prunes old backups. It keeps the ten newest, this run's included, every backup named after this run's, and every backup whose manifest lists the record as `absent`, which is each taken with no install record before it, a first install over the person's own files included. It removes the rest, each manifest last, and never touches an entry it doesn't recognise as a backup. A pruning error is one warning, and the run still passes.

## The sweep exception

[ADR 0057](0057-a-gate-test-names-what-it-backs-and-earns-its-place.md)'s rule looks only at tests a change adds or edits. For #272 only, the owner allowed a sweep of the existing suite (q3), which cut tests that only guard another test or a test helper, restate the harness or the model's judgment, or are minus-one duplicates. The never-cut lists outranked those criteria, together with the issue's keep list, the controls the threat model names and the tests that back an ADR in force. The sweep cut two tests, both in `no-skill-names.test.mjs`, each a minus-one duplicate of a bad case beside it; its list is on the issue. Four more it first cut went back at Test, because their named cover could not catch what they caught. The exception was for #272 alone.

## Why

- **The owner's request** on #272: make the install undoable instead of trying to prevent every bad install. A copy the installer takes itself is always there; a manual one is not.
- **Bounded copies of the person's keys.** Each backup can hold `settings.json`, which can hold API keys, unencrypted. Copying it only when the apply writes it and the prune's bound keep the spread small; the rest is accepted as R47. Encrypting the copies would need a key in reach of the same account, so it guards nothing a reader of the account couldn't undo (q9).
- **Every backup taken with no record is kept,** not only the oldest, so a planted older entry can't push out the real first-install backup (q8).

## Considered and rejected

- **An `--undo` command.** Deferred until a real copy-back shows what it needs.
- **Skipping the backup on a no-op apply.** Every apply rewrites the record, so a backup always matches what the apply did; skipping would be a new guard.
- **An access list set on Windows,** or a confirmation that the Claude home folder is owner-only. The owner chose to inherit (q2), and later dropped the confirmation gate and any claim about the folder (2026-10-19).

## How this was decided

- **2026-10-18** on #272: spec revision 5, its threat-model texts and the ticket cut, approved by the owner on the sensitive route and relayed by the head chef, with the owner's answers q1 to q16.
- **2026-10-19:** by the owner's word, relayed by the head chef, T0, T2 and T3 shipped as one pull request, and R47 was reworded: the backups get the Claude home folder's access, with no claim that the folder is owner-only and no confirmation gate. The Unix modes stay (q1 of the build). The sweep was an exception to ADR 0057, for #272 only.
- **2026-12-24.** PACT-409: the folder is under `~/.pact`, and the page no longer claims owner-only modes on Unix, which the install stopped setting (ADR 0175). The compare with the plan's hash, the read-back and the second link and name checks went with the same change ([log](../log/2026-11-26-the-trusted-machine.md)).
- **2026-12-25.** PACT-470: the backup takes its files from the one list of what an apply changes, the agent-identity step's included ([ADR 0242](0242-one-list-of-the-files-an-apply-changes.md)).
