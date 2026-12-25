# Two Cost limits rows say the same everywhere

PACT-463. Two rows of the Cost limits table were out of step. The limits' numbers stay as they were.

- **Follow-up issues: a default install now gets the trigger rule.** The rules file counts issues that each name a trigger, an event or step that must not happen before the issue lands, and an issue with none is past the limit ([ADR 0127](../adr/0127-a-follow-up-issue-needs-a-trigger-or-it-stays-a-note.md)). The default configuration, which replaces that table on a default install, said only "Issues filed from one review". It now has the rules file's row, and so do the other presets, which had the same short one.
- **Review rounds no longer counts "closing reads".** No rule has asked for one since the shorter review procedure of 2026-11-02. Follow-ups still count.
- **A saved configuration keeps its own table.** Someone who saved Cost limits from the builder keeps the old rows, even when they save again, until they change those two rows there.

## Record

- PACT-463: the ticket and the Test record.
