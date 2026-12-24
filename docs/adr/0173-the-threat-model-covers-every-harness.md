# The threat model covers every harness the pact installs into

The pact installs into Claude Code, Codex, Antigravity and any harness a person describes, and an `npx` launcher fetches it. [`docs/threat-model.md`](../threat-model.md) is one page for all of them: each boundary names what crosses it in each harness, and each control says in which harness it does not hold.

- **The model providers are out of scope.** Codex with OpenAI's models and servers, and Antigravity with Google's, are out of scope, as Claude Code with Anthropic's are. No class and no control covers what a session's context sends them; what each provider keeps of it is set by the owner's account there.
- **The charts stay.** The boundaries flowchart and the quadrant of residual risk by class are there because the owner asked for them. A chart repeats what the text holds, for the reader's eye. A place in the quadrant is judged, not measured.

## What waits for the owner

The owner has not answered these points from PACT-105: two class widenings and one placement. The threat model's "Open gaps" says they are open. The change that carries the owner's answer drops that line, and the model's text follows it.

- **An Antigravity session can start an owner-typed command itself.** The model lists it under "A session takes checkpoints alone". If the owner says no, Antigravity leaves the default install list. Whether such a command can pass for the owner's own word is part of the same call.
- **"What you install and CI run" takes the bootstrap as npm serves it.** The class line names it, and no record here says the owner accepted that.
- **One placement under "The pact gets loosened",** the lead session's pick: a hand-made or old copy that loads beside the pact.

## Why

The new harnesses added code that runs before any dry run or before each shell call, folders the install writes, and two model providers that receive session context. A security read places a finding only on what the threat model names.

## Considered options

- **A second page for the harnesses.** Rejected: the security lenses are handed the threat model, and a second page would hide accepted risks from them.

## How this was decided

- **2026-11-25.** PACT-105 T8, from [spec 0007](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0007-harness-agnostic-pact.md), S15. The owner wrote "I accept the change to the threat model" in the lead session's chat, which relayed it (its decision 88). It covers the scope change.
- **2026-11-26.** The owner accepted what a Codex lens can read and send ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)), which this page had held open. The release app and its key went the same day, and the open question on them with it.
- **2026-12-23.** PACT-408 rewrote the page to say what holds, and renamed its file. It no longer holds a cap of 3,750 words, whose test PACT-114 cut, nor the poster seeing fewer secrets under Codex, whose shells now get every environment variable.
- **2026-12-24.** PACT-443 closed one placement, a project install that tightens Claude Code alone: every harness now reads the settings, and the owner's approval of its pull request accepts the risk that brings.
