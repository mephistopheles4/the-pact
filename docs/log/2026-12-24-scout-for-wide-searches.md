# scout is for wide searches, and changed never runs on the host

PACT-278. A read-through of the rules found three lines that said more, or less, than was meant. No prompts were run to measure the effect.

- **When to use scout.** The rules sent every module lookup and trace to `scout`, even one that a few tool calls would settle. They now send it wide searches and traces across many files, and leave a small lookup to the session. Its description, the website and Scriptorium say the same.
- **How long scout's answer is.** The limit of about 20 lines could cut facts from a wide trace. `scout` now gives only what the question needs.
- **The host fallback.** `AGENTS.md` read as if a `changed` run could fall back to the host. The runner and the hook both refuse that, so it now names `fast` and `full` only.
- **Dropped.** The issue first asked for a rule that an install waits for the owner. The owner dropped it.

## Record

- PACT-278: the issue, the owner's words and the review round.
