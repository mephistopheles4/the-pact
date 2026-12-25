# Agents carry plain job-title names

Each agent is named for the job it does, so a person reading `CLAUDE.md`, a routing decision or a transcript can tell what it does without a glossary: `scout` searches, and each lens is named for the question it asks, such as `behaviour-lens` or `data-lens`. The file name matches the agent's `name:` field.

## Why

- **The old names needed decoding.** "Mech" in `mech-executor` was jargon, and `verifier` and `plan-verifier` sounded like one agent at two stages when they are different jobs.
- **A name should say the job.** A reader who meets it in a transcript knows what the agent was for.
- **One family, one word.** The reviewers all end in "lens", so each reads as a sibling of the others.
- **Consistent with the owner's private research,** which is silent on agent names but prefers plain names over internal codes.

## How this was decided

- **2026-09-26** — The owner chose "plain job titles" from the options in the plan. The work, its plan reviews and its security review are told in [the agent names and allowlists log](../log/older.md#plain-agent-names-and-allowlists-that-were-checked-against-the-real-tools). Built in `3828f29`, which also holds the plan and its reviews verbatim.
- **2026-09-26** — A fresh session confirmed that all nine new names load and no old name does (the check report is in `d0ae7f1`).
- **Not renamed:** the cloud-session scripts still carry the old names until the cloud setup is rewritten to clone this repo. History written before the rename keeps the names used at the time.
- **2026-12-24.** PACT-409: the page names today's agents, the eight lenses and `scout`. The builders and reviewers it named are gone ([ADR 0010](0010-build-in-the-main-session-with-process-tiers.md)).
