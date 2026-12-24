# The cloud setup is retired for now

PACT-191. Replaces ADR 0038, the generated cloud copy; ADR 0088, the pinned Node; and ADR 0091, the pinned third-party code. [ADR 0094](0094-the-pact-has-a-default-configuration-and-skill-sources.md) holds the `skills` list, which the cloud setup was to fetch. [Spec 0029](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0029-retire-cloud-setup.md) has the full list of what changed.

## Decision

- **The pact no longer generates, tests or ships a copy for Claude Code cloud sessions.** `cloud-sessions/` is gone: the generator, `CLAUDE.cloud.md`, both setup scripts, the templates, the test drivers and the Node release keys. So is `gate/tests/cloud-sessions.test.mjs`. A change to the pact text no longer regenerates anything for the cloud, and the owner no longer re-pastes a setup script.
- **Every rule about what a cloud session may do stays,** word for word: it never posts to Linear, the decision model is never asked there, and the agent app's and signet's setups refuse there. The threat model's lines on cloud sandboxes and messages to cloud sessions stay too. A cloud session that still runs is held by those rules and by this repo's own `CLAUDE.md`, `AGENTS.md` and `.claude/`, which Claude Code loads; only the pact is not installed there.
- **The `skills` configuration key stays,** with its checks. Nothing fetches the sources it names while the setup is retired.
- **The threat model no longer lists the cloud setup's pins,** since nothing installs them.

## Why

The owner's call: "can we retire cloud setup for now? it's not working and we keep maintaining it". Cloud sessions were already out of the owner's scope, yet every change to the pact text regenerated the copy, kept its 45 tests passing and asked for a re-paste.

## What it costs

- A cloud session starts without the pact's rules installed. It has only the repo's own instructions and the rules above.
- The setup field the owner pasted holds a self-contained script. It keeps installing the pact as it stood at the last paste until the owner clears the field.

## How it comes back

"For now" means it can come back. The commit to restore is the squash commit on `main` whose title starts `PACT-191:`; find it with `git log --oneline --grep "^PACT-191:" origin/main`. Its parent is the last commit that held `cloud-sessions/`. This repo squash-merges, so the search finds one commit; if it finds more, revert each, newest first.

1. On a branch, bring back ADRs 0038, 0088 and 0091 with the restore command in [the index](README.md#deleted). They hold the setup's design and how its pins are moved, and the `PACT-191:` revert doesn't bring them back, since they were deleted later.
2. Drop the "Superseded" line from each, and make 0088's link to ADR 0087 plain text. Put their lines back in the index, and take their rows off its Deleted list. Commit.
3. Revert the `PACT-191:` commit. Expect conflicts: files it touched have changed or moved since, `gate/` to `gates/` among them.
4. Run `env -u NODE_OPTIONS node cloud-sessions/gen.mjs` (in PowerShell, `$env:NODE_OPTIONS = $null; node cloud-sessions/gen.mjs`), so the copy matches the pact as it then stands, and run the full suite.
5. Write the new ADR, delete this one if the revert hasn't, and give it a row in the Deleted list.
6. The owner pastes the new `cloud-sessions/cloud-setup-wrapper.sh` into the cloud environment's setup field and checks the first session's setup log for its `pact cloud copy <marker>` line.

If the gate's code has moved too far for the revert to apply, the setup is rebuilt from that commit by hand, under a spec of its own.

## How this was decided

- **2026-12-23.** PACT-401: the steps back now restore the three deleted ADRs first.
- **2026-12-24.** PACT-392: the coverage hint left the rules that stay, because [the pact removed it](0235-the-coverage-hint-is-removed.md).
