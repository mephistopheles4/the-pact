# The pact is not designed around mise

How Node gets on a machine is the person's choice. No pact rule rests on mise, and no doc here recommends it. Replaces ADR 0087, which had the docs install Node with mise.

## Decision

- **No rule rests on it.** The Easy asks rule's "never easy" list no longer names `mise trust`.
- **The docs ask for Node 24 or later,** and name no way to install it.
- **An install's apply is a checkpoint, and never an easy ask.** The threat model said that an apply and `mise trust` wait for the owner's word, as a pact rule. No such rule exists: the Checkpoints rule adds no stop of its own. The threat model now says what the rules do. This repo's `AGENTS.md` still asks for the owner's go-ahead before an apply here.

## What stays

- **The guards read past `mise x --`,** as they do `env`, `time` and `npx`. Without that, `mise x -- git worktree remove` would get past the cleaner's check, and `mise x -- git commit` past the identity check where the parser runs.
- **The threat model still counts a trusted mise config** among the code that runs with the owner's rights. That is a fact about a machine that uses mise, not a rule.
- **Tests may use a mise path or command** as an example.

## Why

The owner's words, relayed by the lead on 2026-12-11: "nuke that, mise has no place in the pact" and "yeah no hard stops in the pact just checkpoints as they user wants". Then, narrowing it: "its ok to test i was just pointing that we shouldnt design the pact around mise".

## What it costs

Nothing in the rules names `mise trust` as a step to keep off the easy list. The list of easy asks is closed, so it still isn't one.

Older logs and specs that name mise are history and stay as written. An older ADR says what holds ([ADR 0232](0232-an-adr-says-only-what-holds-now.md)).

## How this was decided

- **2026-12-23.** PACT-401: an older ADR no longer stays as written; [ADR 0232](0232-an-adr-says-only-what-holds-now.md) has it edited.
