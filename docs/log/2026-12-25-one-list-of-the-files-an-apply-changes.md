# One list of the files an apply changes

PACT-470 ([ADR 0242](../adr/0242-one-list-of-the-files-an-apply-changes.md)). The install's plan now ends with one list of the files it changes, in `gates/install-list.mts`, and the backup, the dry run's count, the final check and the closing line read it.

- **The final check looks at every file on the list** but the agent-identity step's, which that step checks itself. For a file shared with the owner it reads the pact's own entries only.
- **The backup covers the agent-identity step's files.** One the step reaches through a link is left out, and the dry run says so in a `NOTE:`.
- **The undo guide** in `docs/install.md` has a table, What a backup can list, with how to put each shared file back.
- **Unchanged:** the order of the writes, what an install refuses, and the record's and the backup's formats.

## Record

- PACT-470: the design, the review rounds and the Test record.
