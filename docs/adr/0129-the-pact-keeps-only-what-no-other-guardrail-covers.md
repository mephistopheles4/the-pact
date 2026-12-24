# The pact keeps only what no other guardrail covers

A rule stays in the rules file only if its reason names a gap that no other guardrail covers: not Claude Code's harness, and not the pact's own threat model, poster, cleaner, gate or hooks. A rule the threat model names as one of its controls never counts as covered by it: the threat model relies on it. [`docs/rule-reasons.md`](../rule-reasons.md) holds each rule's reason, one row per rule. Review holds the two together, as `AGENTS.md` says under "Reviewing a change here"; no test does.

- **Where the harness covers a failure, the harness wins and the rule goes.** A rule that overlaps it stays only for a gap of its own, and its row names that gap.
- **A hard guarantee belongs in a deny rule or a hook.** The rules file is context to the model, not enforced configuration.
- **Check each rule against the harness again when Claude Code changes.** A release can take over a rule, and the harness's own instructions to the model aren't published and can change.

## Why

A line that restates the harness costs words in every session, and where it disagrees with the harness it confuses the auto-mode classifier. The owner asked for a scan of the rules after grimoire did the same for head-chef, then asked that the text not grow back.

One cut shows the point: a rule proposed a fresh session past about half the context window, which worked against Claude Code's own compaction.

## What was weighed

- **Reasons as comments beside each rule, stripped by the renderer.** Not taken: the renderer and the builder would both change, for text no session loads. A docs table costs no session a word.
- **A test that pins a rule's words.** Not taken: it makes a cut sticky.

## How this was decided

- **2026-10-11.** ADR 0056 (#186) set the first test for keeping a rule: the harness doesn't prevent the failure, the model doesn't reliably avoid it, and the miss is expensive or silent.
- **2026-10-31.** #450: the scan, the reasons table and a word budget held by a test. The owner asked for the scan and widened it, relayed by the lead.
- **2026-12-23.** PACT-404: what still held of ADR 0056 moved here, and that page is deleted. This page still described the budget test, which is gone, and a periodic threat-model revision, which [ADR 0132](0132-the-threat-model-holds-accepted-threat-classes.md) dropped.
