# The record holds the owner's ask, quoted

Each issue, ticket, spec and pull request quotes the owner exactly: the words that started the intent and the words that started the task, with the agent's words they answered when they don't stand alone, and nothing else from the conversation. Where no words of the owner's are behind one, it says so and why. The post's own text comes first, and the quotes stand below it, under "Why this exists". The rule is in [`pact/posting.md`](../../pact/posting.md). An example the owner gives becomes an acceptance claim with its measure. With no record, the ask is quoted in each hand-off. The review procedure hands every lens the request, and `unstated-lens` compares the spec or the result with it.

## Why

- **The owner's ask (#462):** "all we really need is to capture the intent in the start so we can detect drift after build. if intent itself drifts cuz its paraphrased then everything that follows will drift too"
- **What happened before it:** a one-sentence instruction was filed in a session's paraphrase; the spec dropped its size, three review rounds added rules, and every review compared the build with a spec that had already drifted, so nothing failed.
- **Where the quoting went:** no rule ever required it. Sessions quoted the owner as a habit, to back "Owner decision, from chat"; once a lead session filed the issues, the habit never reached the record.
- **Why the pact, not this repo:** acceptance claims, each quality's Enough and the cost limits are judged against the ask, so the quoted ask goes to the lenses with the spec, at Design and at Test, in every project.

## What was weighed

- **Quote the conversation.** Not taken: "we are overcorrecting by quoting everything, well end up having the whole transcript on github". Only the sentences that define the work or change its scope are quoted.
- **Run unstated-lens at Test, a named-gap rule, growth figures in reports.** Dropped when the owner narrowed the scope; each can be filed on its own.

## How this was decided

- **2026-12-24.** PACT-409: the page says where the quotes sit today and that there are two. The word budget and the closing read it named are gone. The file is renamed to match.
