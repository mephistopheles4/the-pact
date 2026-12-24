# The moves name practices; a person binds their own skills

The moves in [`pact/rules.md`](../../pact/rules.md) describe practices and name no skill. A person brings their own skills through the configuration, which places each on a stage of a workflow, with when it is used or offered. The lenses and `scout` are named in the pact's text, because they are its own.

- **A stage's skills run in the order its table lists them.** A skill whose condition doesn't fit the work, or that the owner declines, is skipped.
- **A skill the agent can't invoke is read and followed** ([ADR 0172](0172-a-skill-the-model-cant-invoke-is-read-and-followed.md)).
- **A missing skill** is said in one line, and the work goes on.

## Why

- **The pact should stand on its own practice.** A rules file that routes every step to named skills reads as a wrapper around one person's tools, and a person without them cannot follow it.
- **Binding one's own tools needs an empty slot.** While the default text named other skills, a person either replaced whole moves or ended up with two tools for one step.
- **The agent's confidence is no measure of the work.** Agents overrate their own success (Kaddour et al., 2026), so checks that could have failed are the evidence.
- **Questions sharpen the intent.** Questions a model asks draw out better specifications than the prompts people write unaided (Li et al., ICLR 2025).
- **The owner stays in control of agentic work,** the case Huang et al. (2025) study.
- **Building test-first** reduces defects at a cost in time (Nagappan et al., 2008).
- **The owner needs a minimum of understanding to own the result.** Lin et al. (2026) argue for such a minimum, and "Stay the owner" states it.

## How this was decided

- **2026-10-08.** The owner asked for each move to say what the person and the agent do and why, with no skill named. Decided in mephistopheles4/the-pact#123, and built in #126.
- **2026-12-23.** PACT-404: the page still described blocks inside the moves, a command form that made the agent stop with a `▶ Your move` line, and gated clauses. Skills now sit on workflow stages, and the rest is gone.
