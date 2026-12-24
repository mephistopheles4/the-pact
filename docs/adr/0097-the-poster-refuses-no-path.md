# The poster refuses no path

The poster's `path/machine` rule is gone (#364): its scan no longer refuses this machine's home or temp folder, user name or host name. This replaces ADR 0086, which kept that rule when `path/local`, the rule that refused a path by its shape, went.

## Why

- **It refused ordinary work.** Since 2026-10-17 the temp folder on the owner's machine is a folder on the Dev Drive that names nobody, so every scratch and test-output path counted as "this machine's temp folder" and was refused. Sessions read that as the poster refusing absolute paths.
- **The owner wants no path check in the poster** (in chat, 2026-10-22). The owner declined the sensitive route for the change, in chat.

## What stays

What the scan still refuses is in [ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md). The read before posting looks for secrets and personal details; a user or host name and a home path are not personal details there. A gh error line is still shown only when it trips no scan rule; with no path rule, a line naming a local path is shown.

## The risk

A path that names the owner, such as one under their home folder, can reach a post. The owner accepted the risk on 2026-10-22, in chat, and the threat model holds it under [Posts are public](../threat-model.md#accepted-threat-classes).

## How this was decided

- **2026-12-23.** PACT-402: what the read before posting looks for, and where the risk is held, now follow ADR 0126 and the threat model, which had moved on. ADR 0086, which this page replaced, is deleted.
