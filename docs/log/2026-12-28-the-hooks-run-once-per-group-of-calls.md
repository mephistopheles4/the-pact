# The hooks run once per group of calls

PACT-509. In Claude Code the usage and hand-off hook runs once after each group of tool calls the model makes together. It ran after every call; on the owner's machine that was about twice as often.

- **The change.** The pact's `PostToolUse` entry moves to `PostToolBatch`; `UserPromptSubmit` stays. An install takes the old entry out and leaves the owner's own hooks. The scripts still answer `PostToolUse`, which Codex uses.
- **The version.** Claude Code's docs and changelog don't say when `PostToolBatch` came. Its name is in 2.1.118's program and not in 2.1.117's. The pact already needs 2.1.318. A Claude Code from before 2.1.118 never runs the entry, and by the changelog one from before 2.1.101 ignores the whole settings file over an event it doesn't know. None that old was tried. The dry run that adds the entry names the version the pact needs.

## What was seen

Claude Code 2.1.358 on Windows, in a throwaway home with a stand-in model server and a made-up key, ran the hook scripts from this change through a `settings.json` written by hand in the installed form. On 2.1.318 the hook also ran once per group, reminded once and stayed quiet for a subagent; the write was not seen there.

- **A group runs the hook once.** Its input has the session's id, the transcript's path and every call in the group, a denied call and a failed one included.
- **One reminder, not four.** Past the line, four calls made together put the whole reminder into context four times on `PostToolUse`, since the four hooks ran at once and none had yet written that it had asked. On `PostToolBatch` it came once. In a group of three, past the weekly line too, the usage note came through beside it.
- **A write is seen in time.** A group that wrote the hand-off file drew no reminder. The next came once the context had grown by more than 20,000 tokens. It can come one model step late, as on `PostToolUse`: the hook reads the transcript, and Claude Code may not have written the reply there yet.
- **Subagents stay quiet.** A subagent's group carries `agent_id`, and the hook says nothing there, as before.

The wait from the end of a model reply to the next request, median of 15, with calls that only read a small file:

| Calls in the group | No hook | `PostToolUse` | `PostToolBatch` |
| --- | --- | --- | --- |
| 1 | 13 ms | 66 ms | 66 ms |
| 6 | 38 ms | 120 ms | 95 ms |

So a single call waits as long as it did, and a group of six waits about 25 ms less and starts one Node in place of six.

## Codex and Antigravity

- **Codex keeps `PostToolUse`.** It has no event per group. `PreModelRequest` is in 0.173.0, the oldest the pact supports, but its docs say its output "can't change the model's context", so a reminder there would reach nobody.
- **Antigravity** already runs the hook once per model call.

## Not tried

- macOS and Linux with a real Claude Code; CI runs the scripts and the install there.
- A compaction, and figures from the status line. Nothing in those paths changed; [the 2.1.354 run](2026-12-24-claude-code-takes-the-pacts-parts.md) saw both.

## Record

- PACT-509 (Linear): the owner's words, the oracle's counts, the look at the guard and the athanor check, and the review rounds.
