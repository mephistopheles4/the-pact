# banish runs at the end of Build, and the model may start it

PACT-332, ticket T2 of PACT-330. The owner had banish's clean-up locked behind typing it, and seldom typed it.

- **Unlocked.** `pact/commands/banish.md` drops `disable-model-invocation`. The render now writes Codex's `agents/openai.yaml` only for a command that keeps the switch, so `pact-banish` gets neither the policy file nor the switch in its skill, on Codex and Antigravity alike; every other command keeps both. An apply over an older install removes the installed `pact-banish/agents/openai.yaml`.
- **Split.** The prose half (reader-lens's tells 8, 9, 11 and 12 in comments and prose, with its step 4's keep list) runs on every run. The code half (unneeded defensive checks, over-abstraction) runs only on the owner's own words in the session; a run the session starts, or one relayed to it, lists the code half's candidates instead, which go to reader-lens at Test or, when it does not run, to the owner as a trade-off. Neither half is a checkpoint a session takes for the owner. The security keep list gains secret masking and redaction, and what keeps personal data out of logs and output, and the threat model says the split holds only as a rule.
- **The Build step.** Five presets (the spec's four, and `level-3-matt-pocock`, which T1 gave a test-first step) end Build with `/pact:banish`, used at every tier, after the tests pass and before the push and draft PR, so CI sees the result. The shipped `pact/workflows/software-delivery.md` has no skills column, so it is unchanged; the default configuration and the Scriptorium page carry the step.
- **reader-lens** says at Test when a tell 8, 9, 11 or 12 in added comments or prose means the banish step missed it or did not run, and reports the code-half candidates it agrees with; one that touches the keep list, or how secrets or personal data are masked or kept out of logs, output and posts, goes to the owner as a trade-off.
- **Threat model.** Under `A session takes checkpoints alone`, banish is named model-startable by design; a steered session running the code half fits `Text steers a session`.
- **Your configuration.** A preset change does not reach `~/.pact/builder.json`: add the banish step to Build in Scriptorium.

## Record

- PACT-330 (Linear): the spec is the document on the issue, with S5.7's dated amendment.
- PACT-332 (Linear), comments: "Build: done, draft PR #925 stacked on #924" (1589cca2); "Test round 1 on ae6c25a8" (083bc0f6), with the four lens reports word for word; "Lead's picks on Test round 1's three open rows" (408178be); "Test round 2 on 48a7193b, final", with the standards pair's reports; and the status comment (63f0001a).
