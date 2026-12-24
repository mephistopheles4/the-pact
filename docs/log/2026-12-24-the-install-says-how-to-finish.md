# The install says how to finish when the packages are in the way

PACT-455. Three messages about the pact's npm packages said too little, or sent the reader to the owner for something the reader could do. Only what is said changes: no new stop, and no new refusal.

- **Old packages that can't be moved.** The apply still stops partway. It printed "stop and tell the owner"; now it says to close what uses `~/.pact/deps`, then run the dry run and apply again, which finishes the install.
- **New packages that can't be moved in.** With the old ones put back, the apply gives that same next step. When they can't be put back, it ended as "failed while it ran"; now it says that `node_modules` is missing, which folder holds the old packages, and the next step. When there were none before, it no longer says that they were put back.
- **A run where only the packages change.** The dry run said "Nothing to do." It no longer does, and its prompt line no longer gives `nothing` as a reason to skip, so the `npx` launcher offers the apply.
- **Left as it is:** with `node_modules` missing, a Codex session with agent identity on can run no command, because its guard reads Codex's settings with one of those packages. The message says to run the next step outside Codex.

The three came from the QA review of PACT-453.

## Record

- PACT-455: the ticket, the review round and the Test record.
