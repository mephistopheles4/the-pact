# The rules load by situation, and stop contradicting each other

PACT-382. The owner noticed that sessions follow their rules and stop using judgment, and that the pact was trying to manage too many things in one text.

- `pact/rules.md`: "Who leads", "Checkpoints", "What waits" and "Judgment first" are new. A table, "Where to go next", says what to read per situation. Everything below the `pact:work` line installs as `~/.pact/work.md`.
- `pact/review.md`: a missing threat-model reference no longer stops the security pair. Reopening a stage for a high security finding is a checkpoint, once. The held-back pair's trade-off is gone.
- The security pair, required lenses and typed skills' lenses no longer count toward the lens limit.
- Two of the owner's moves are edited: "Checkpoint the seams" loses "published" and who picks, and "Sense the work" loses "or a request looks misread".
- `pact/workflows/`: each opens by sending a session to the work file, and no stage says who decides. `posting.md` loses its copies too.
- `gate/`: the renderer cuts the source, the install writes and hashes the work file, and the review folder shows it. `builder/` previews it.
- `gate/tests/routes.test.mjs`: every text a session reads is reachable from the table, and none but the rules file words a checkpoint as a wait, by the listed phrases.
- [ADR 0225](../adr/0225-rules-load-by-situation-and-a-session-follows-its-lead.md) records the choice.

## Record

- Issue: PACT-382: the spec (revision 4, approved by the lead, decision 978), its two review rounds, and the scenario runs before and after.
