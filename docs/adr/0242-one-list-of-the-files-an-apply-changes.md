# One list of the files an apply changes

PACT-470. The backup, the dry run's count of it, the final check, the closing line and the undo guide all follow one list of the files an apply changes. Each used to name its files by itself, so a new file had to be added in several places.

## Decision

- **The plan makes the list, last.** `gates/install-list.mts` builds it from what the plan already worked out, and `planHome` hands it on. One entry for each path: whether this apply writes it, what was there before, and how the final check looks at it.
- **Its readers name no file.** The backup and the dry run's `Backup:` line take the entries the apply writes; the final check runs each entry's looks in order; "all files verified" means every look passed.
- **A file shared with the owner is read for the pact's own entries only:** those the record keeps are there, and those this apply took out are not. An edit of the owner's is never a mismatch.
- **The agent-identity step's files are on the list for the backup.** The step runs after the final check and keeps its own check, so they have no look.
- **The writes keep their own order,** in `applyHome`. The order is deliberate, and the list doesn't drive it.
- **The undo guide has a table of every path a backup can list,** with how to put each shared file back.
- **A test holds them together.** `gates/tests/install-list.test.mts` compares a throwaway home before and after an install with everything on, the real identity step included, and fails on a changed file the manifest doesn't list or the guide doesn't name.

## What it leaves out

- **The packages** in `~/.pact/deps/node_modules` are on the list for the final check, never the backup: npm makes them again from the lockfile. The program gh installs for gh-app-auth is a pinned download too, and is not listed.
- **A file only the identity step writes, reached through a link.** A backup never copies through a link, and refuses when a file it must copy is one. Listing this file would make an install refuse that passes today, so the backup leaves it out and the dry run says so in a `NOTE:`.

## Considered and rejected

- **Adding each missing file to each hand-written list.** The next file would have to be added to all of them again.
- **A list that drives the writes.** Several files have to be written before or after others, such as a script before the hook that starts it.

This amends [ADR 0093](0093-installs-back-up-what-they-replace.md), whose backup takes its files from the list, and adds a module to [ADR 0239](0239-the-installers-decisions-are-cut-by-job.md).

## How this was decided

- **2026-12-25.** PACT-470: the owner chose one list over fixing each part, after an architecture review.
