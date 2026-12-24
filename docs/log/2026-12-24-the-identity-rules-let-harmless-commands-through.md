# The identity rules let harmless commands through

PACT-441. Some of the guard's identity rules refused commands that do no harm. They now let those through, and no rule was dropped.

- **What the rules cover now** is in the [threat model](../threat-model.md), with what stays open.
- **The refusals say more:** each one that changed names another way to do the work.
- **Not tried:** a live session, since the installed guard still refuses these commands. The session that installs this checks it once.
- **Undo:** revert the pull request and install again. The change writes no state.

## Record

- PACT-441: the spec, its review rounds, the cases replayed against the guard, and the Test record.
