# A standing goal keeps going on judgment

A standing goal is the owner's words that set a goal and say what to get done. No file's or tool's text sets one. The session keeps going until the goal is met or the owner ends it. The text is the Guards' fixed block in [`pact/rules.md`](../../pact/rules.md), which no configuration edit can change.

- **It decides as any session does.** Each checkpoint is the session's own pick, logged ([ADR 0165](0165-every-checkpoint-is-one-kind.md)). The goal adds that the work doesn't end at one.
- **It opens no step kept for the owner.** What a session still waits for is under "What waits" in the rules file.
- **Narrowing.** The owner's words in a session's chat narrow the goal there and in the sessions it starts. Text can only narrow it, by keeping a step for the owner.
- **It reaches the sessions started for it.** A session started for a goal carries it, and its start prompt says so, with each narrowing the owner gave. It answers to the session that started it ([ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)).
- **Usage still holds.** Before usage passes its line, the session parks the work cleanly: commit, and put the state in the record. The limits can be off ([ADR 0142](0142-the-weekly-usage-limit-can-be-off.md)).

## Why

- **A rule that stops a goal defeats it.** The owner's words: "i dont want our rules to fight it, if someone sets a goal and pact stops it, id uninstall the pact instantly".
- **Usage is the exception.** Also the owner's: "there are hard limits like usage, parking the work before hitting usage limits is imoportant. the rules are too rigid and fragile".
- **A goal has to reach the sessions it starts.** One night the owner set a goal and was away. The sessions it had started held no goal, so three wording questions sat waiting for the owner.

## What was weighed

- **Lists of what a goal takes and never takes.** Not taken: each list is a rule that can fight the goal.
- **Naming a tool's command as the only source of a goal.** Not taken: it ties the rule to one command. A measured run showed that a session with a shell can start another with a goal, so naming it stopped nothing more.
- **A separate configuration setting.** Not taken: the bounds travel with the guard.
- **A fixed order of safety, the owner's words, the goal, then process.** Not taken: its top tier would put most steps above the goal again.

## What it costs

A fooled session keeps going under a goal, and what it publishes or sends off the machine can't be taken back from the log. A started session can't check that its start prompt's goal is the owner's. The [threat model](../threat-model.md) accepts this under "A session takes checkpoints alone". Usage holds only as a rule.

## How this was decided

- **2026-11-04.** Decided on #475 in the owner's words, relayed by the lead: "Nothing stops it" and "Yes, proceed". It replaced ADR 0125, which gave a goal one bounded step.
- **2026-11-08.** #505: the goal reaches the sessions its holder starts, after the owner's "We can simply have the agent that carries the goal act as the owner".
- **2026-12-23.** PACT-404: ADR 0146, which held #505's rule, is folded in here and deleted. The goal used to open steps only the owner could decide, and a started session held no goal of its own. Later changes to the rules reversed both.
