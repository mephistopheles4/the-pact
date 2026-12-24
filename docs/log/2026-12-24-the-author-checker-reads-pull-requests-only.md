# The author checker reads pull requests only

PACT-414. `gates/tracker-authors.mjs` loses its `issue <n>` mode. PACT-413 took out the one guide that used it, and the mode still marked GitHub issue text as the owner's.

- **What goes:** the issue and event reads, the issue body record, the label records with their three reasons (`label-no-event`, `label-not-owner`, `label-removed`), and the quoting of a label's name in the SUMMARY line. `issue <n>` now exits 2 before any call, as any unknown kind does.
- **What stays as it was:** every check on a pull request. Its own comments still come from `issues/<n>/comments`, which is where GitHub keeps them.
- **The tests** that ran through the issue mode run through `pr <n>`. Only the tests of issue bodies and labels are gone.

[ADR 0089](../adr/0089-tracker-authors-are-read-through-rest-where-graphql-is-refused.md) says what holds now.

## Record

- PACT-414: the review rounds and the Test record.
