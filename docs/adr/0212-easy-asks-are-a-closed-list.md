# Easy asks are a closed list of two

PACT-71. This gathers the reasons and the rejected options of [spec 0014](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0014-easy-asks.md), which the repo no longer holds (PACT-269). The rule is in [`pact/rules.md`](../../pact/rules.md), under "How the agent helps".

## Decision

Two named steps go ahead on the session's own pick, and no one holds them, a lead in Auto mode included: adding an opt-in tool that sends nothing and holds no identity to the `tools` list, and rebuilding the owner's own Scriptorium page. They are checkpoints like any other, logged for the owner to review after. Everything that loosens a control, sends off the machine, writes a secret or changes who a session acts as stays out.

## Why

The rules already had no stop of their own, but a lead in Auto mode held every checkpoint for the owner's word, so small, easily undone asks waited too.

The session runs the dry run or check itself and records only the verdict and counts, because the raw output can hold repo and model names.

## What was weighed

- **Open tests a session applies to any ask.** Not taken: the first draft had three, and the spec review found they let in steps that switch off a guard, send off the machine or trust a clone's configuration ([log](../log/2026-11-28-easy-asks.md)).
- **An install's apply as an easy ask.** Not taken: in this repo it needs the owner's go-ahead.
- **A wait for what is "never easy".** Not added: the list says what isn't easy, and those steps stay ordinary checkpoints.
