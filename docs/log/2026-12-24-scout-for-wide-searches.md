# `scout` is for wide searches, and the `changed` test tier has no host fallback

PACT-278. A read-through of the rules found three lines that said more, or less, than was meant. No prompts were run to measure the effect.

- **When to use scout.** The rules sent every module lookup and trace to `scout`, the read-only search helper, even one that a few tool calls would settle. They now send it wide searches and traces across many files, and leave a small lookup to the session. Its description, the website and Scriptorium say the same.
- **How long scout's answer is.** The limit of about 20 lines could cut facts from a wide trace. `scout` now gives only what the question needs.
- **The host fallback.** The gate's tests run in athanor, the Docker test runner, in one of three tiers: `fast`, `full` or `changed`. When athanor can't run, `fast` and `full` may run on the host. `AGENTS.md` read as if `changed` could too, which the runner and the hook both refuse. It and the gate test guide now name `fast` and `full`.
- **Dropped.** The issue first asked for a rule that an install waits for the owner. The owner dropped it.

## Record

- PACT-278: the issue, the owner's words and the review round.
