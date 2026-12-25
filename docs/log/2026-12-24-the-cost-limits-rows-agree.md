# One Cost limits table everywhere

PACT-463 and PACT-472. The rules file, the default configuration and every preset now hold the same Cost limits table. Three rows were out of step.

- **Tests added: the limit is 0.** The rules file let two such tests through per change before it asked; the presets, and so a default install, let none. The owner chose none (PACT-472). All of them count the rules file's three kinds: a test that backs no claim, one that repeats a test that already does, and one that pins how the work is done rather than what it does. Presets had the first two. "At the limit" is the presets' text, which reads right at 0. The one wording was the lead's pick, not the owner's words.
- **Follow-up issues: a default install now gets the trigger rule.** The rules file counts issues that each name a trigger, an event or step that must not happen before the issue lands, and an issue with none is past the limit ([ADR 0127](../adr/0127-a-follow-up-issue-needs-a-trigger-or-it-stays-a-note.md)). The presets said only "Issues filed from one review".
- **Review rounds no longer counts "closing reads".** No rule has asked for one since the shorter review procedure of 2026-11-02. Follow-ups still count.
- **The default configuration no longer edits Cost limits.** Its table is the rules file's, so `builder/default-config/` holds no copy of its own, and a later change to the rules file's table reaches a default install once the presets have it too. The dry run's security-defaults line names one part fewer.
- **A saved configuration keeps its own table.** Someone who saved Cost limits from the builder keeps the old rows, even when they save again, until they change those rows there.

## Record

- PACT-463: the ticket and the Test record.
- PACT-472: the owner's decision on the limit.
