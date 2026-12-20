# The gate holds the rendered rules under the lowest harness cap

PACT-358. Three gate test assertions held the rendered rules under a fixed 14000 bytes: `gate/tests/harness-render.test.mjs` (C7, configured and unconfigured) and `gate/tests/install-smoke.test.mjs` (C1, C3). No harness verifies a limit that low, and the number stopped PACT-346 from adding two sentences to the moves. The owner, through the oracle: "Dude, this is really tiring. We added like 2 sentences and now we're complaining about a cap." To the proposal to replace the 14000 limit with the lowest verified harness limit: "Go ahead with that, please." (lead decision 589). It loosens a bound, so it is a spec change, and those words approve it.

- **The limit** is `lowestRulesCap` in `gate/tests/text.mjs`: the lowest `rules.cap` or `rules.sharedCap` of any harness in `harnesses/known.json`. Today that is Antigravity's 24000 bytes. A harness added with a lower cap lowers it.
- **The bad case:** a list whose lowest cap is a shared cap gives that cap, a text of that size is not under it, and a list with no cap is refused. Swapping the minimum for the maximum fails the test.
- **Not changed:** the install's own per-harness `rules-cap` refusal in `gate/harness-render.mjs`, and PACT-349's open question about Codex's `sharedCap`.

## Record

- PACT-358 (Linear): the item holds the request and the change; the Test review is its comment.
