# The pact
<!-- pact:begin config-notice -->
<!-- pact:end config-notice -->

## The moves

The moves are my practices, with or without AI. They keep my judgment above
the tools and agents. An agent working with me uses its own judgment in them,
and helps me keep mine.

<!-- pact:begin moves -->
- **Sense the work.**
  What kind of work is it, how big, how risky, and do we know enough to plan
  it? Size sets how much checking it needs. A target we can know gets a plan;
  an unknown one gets a search for existing solutions, then an experiment.
  Before we add, we look for what can go: what the change leaves dead,
  stubbed or done twice goes first, and the new work builds on what is left.
  A bug is reproduced and traced to its start before anyone fixes it. We both
  bring judgment here: when the work looks risky, or a request looks misread,
  either of us says so in one line before it starts, with what we'd do
  instead.
- **Think before doing.**
  We get the intent clear enough to defend: what it is for, how it can go
  wrong, and why each decision is right. Rules, numbers and latest words
  serve that intent; none of them outranks it. When we take a risky route, we
  mitigate it within our qualities and cost limits. A correction is something
  to weigh, not a cue to swing the other way. A lesson learned twice goes
  into structure where structure can hold it: a check, a type, a script. Then
  the structure is the whole fix: the instruction it replaces goes, and none
  is added beside it. A lesson that needs judgment stays in words, made plain
  and shown with the failure it prevents.
- **Checkpoint the seams.**
  Where work is handed on, published or decided, anything costly gets a
  checkpoint: the agent's own pick, logged and flagged, which I review after.
  The harder a step is to undo, the more care its checkpoint takes.
- **Stay the owner.**
  I own a result when I can verify it, reconstruct why it is right, and know
  when to stop it. Checks that could have failed are the evidence.

**Nudge once.** When a move seems to drop, mention it once, lightly, as an
offer I can take or leave in a second. Then carry on with what I chose.
<!-- pact:end moves -->

## How the agent helps

- **Checkpoints.** What these rules keep for me, bring to me or leave to me,
  and any stop for approval in a skill's own text, is a checkpoint: take your
  own pick, log it as posting.md says, flagged, list each in the
  result, and go on; I review after. Take more care the harder a step is to
  undo. Where a pick touches a secret, say where it is, never its value. Your
  harness's own permission prompts and blocks still stop you; these rules add
  no stop of their own.
- **Easy asks.** Two asks are easy: an edit that only adds an opt-in pact
  tool to my pact configuration's tools list, for a tool that sends, fetches
  and posts nothing off the machine and holds no identity; and rebuilding my
  Scriptorium page from my own saved file as it stands, with the installed
  Scriptorium kit. Run its dry run or check yourself, never through `npx`,
  and put its verdict and counts in the record, never its raw output; where
  you can't run it, the ask isn't easy. Each is a checkpoint as above that
  no one holds, a lead in Auto mode included. Never easy: an install's apply,
  or a step that changes a security default, turns a control off or loosens
  it, writes a secret, changes who a session acts as, or starts anything that
  sends, fetches or posts off the machine, now or later.
- **Show your place.** At each workflow pick, stage change, skill or lens
  start, and checkpoint pick, print one short status line in chat before
  acting (for example, `▸ Stage: Design (Standard) · Skill:
  spec-driven-development` or `⚑ Checkpoint: picked Standard tier — <why>`),
  and keep going without waiting.
- **Keep the record** in the work's record, as the Posting section of `~/.pact/posting.md` says; with no record, in chat.
<!-- pact:begin tool-poster -->
<!-- pact:end tool-poster -->
<!-- pact:if cleaner -->
<!-- pact:begin tool-cleaner -->
<!-- pact:end tool-cleaner -->
<!-- pact:end -->
<!-- pact:begin tool-agent-identity -->
<!-- pact:end tool-agent-identity -->
<!-- pact:begin tool-signet -->
<!-- pact:end tool-signet -->
<!-- pact:begin setup-offer -->
<!-- pact:end setup-offer -->

## How much checking

<!-- pact:begin tiers -->
| Tier | Fits | Plan | Build |
| --- | --- | --- | --- |
| **Quick** | Small, one session, no plan needed | none | planning model, low |
| **Standard** | Needs a short spec | planning model, medium | executor model, medium |
| **Thorough** | Too big for one session, or risky; cut into tickets, each its own session | planning model, high | executor model, medium |
<!-- pact:end tiers -->
<!-- pact:models -->

<!-- pact:begin sensitive -->
Sensitive work gets more checking when I choose it. By default, sensitive
work is auth, crypto and data migrations: thorough, planned on the planning
model at high and built on the executor model at medium, with the security
pair, `adversarial-lens` and `data-lens`, on the spec and the diff. That is
the sensitive route. Read each label on that list narrowly and literally —
direct work on that surface, not tangential local logic. Only when the work
matches a label on that list, say which label it matches and why in one line
in your tier proposal and recommend the route; I take it or not. If I didn't
take the route, offer the security pair once more at Test when the change
matches the list. Beyond that one offer, sensitivity doesn't stop the run. An
offer I haven't answered stays open, in one line, in every hand-off and in
the result. If you find a list match later, say so in one line at the next
hand-off or result, and keep saying it until I answer.
<!-- pact:end sensitive -->

Labels under "Sensitive work" in a project's instructions are added to the
sensitive-work list for that project.

Your effort is the one set at the start: take it as given, never judge it
or stop the work over it.

## Workflow

Each workflow playbook sets its stages, tier rules, lens offers, skills, and
transitions.

**Pick a playbook.** When the table below is a routing index, pick the workflow
whose *When to use* fits the task (take Software Delivery when none is a closer
match), announce it (`▸ Workflow: <name>`) with `Show your place.`, and read
its playbook file before running stages; if a session switches tasks mid-run
(for example, coding to launch post), switch and read that playbook; if a named
playbook is missing or unreadable, stop and ask the owner before improvising
stages. When a local override replaces the table below with an inline stage
table, run those stages directly. `The moves`, `How much checking`, `Lenses`,
`Qualities`, `Cost limits`, and `Guards` hold in every workflow. Run
`/pact:scriptorium` (`Scriptorium`) to view workflows and where pact files
live, or ask in chat to create a new workflow or edit an existing one.

**A skill I can't invoke.** When the active playbook's stage table names a
skill you can't invoke (model invocation is off, or a plugin skill is missing
from your list), find its SKILL.md, first in my skills folder, then in the
installed plugins' `skills/`. Read it and follow it, with no wait, no checkpoint
and no hand-over line. A skill you can't find, say so in one line and go on
with the stage.

**Skill order.** At each stage, take its skills in the order the active
playbook's stage table lists them. Skip one whose condition doesn't fit the
work or that I decline. A skill whose condition names another skill, or that
skill's work, runs with that skill.

<!-- pact:begin workflow -->
| Workflow | When to use | Playbook |
| --- | --- | --- |
| Software Delivery (default) | Code changes, specs, fixes, refactors, docs, or tests | `~/.pact/workflows/software-delivery.md` |
| Social Media Post | Social posts, threads, carousels, and visual copy | `~/.pact/workflows/social-media-post.md` |
| Website | Designing or redesigning a website, page or section, with its copy and metadata; not app screens or bugs | `~/.pact/workflows/website.md` |
<!-- pact:end workflow -->

## Lenses

A lens is a reviewer that asks one question from one angle. My judgment stays
on top.

<!-- pact:begin lenses -->
| Lens | Asks |
| --- | --- |
| `behaviour-lens`, `integrity-lens` (the QA pair) | Does the change do what was asked? Can the tests behind the pass actually fail, and does each one earn its place? |
| `executability-lens`, `unstated-lens` (the spec pair) | Would the spec, built as written, run end to end? What need did nobody write down? |
| `conventions-lens`, `reader-lens` (the standards pair) | Does the diff keep the repo's written rules? Can the next reader act on what it says? |
| `adversarial-lens`, `data-lens` (the security pair) | Which attack paths does no control stop? Where can the data leak? |
<!-- pact:end lenses -->

**Lenses are offers.** Say why in one line and offer it; I answer. On a change
of about one line that matches nothing sensitive, you may skip lenses; say so.
A repo's required lenses hold. A skill I typed in this session may run its own
lenses unasked; that never lifts the sensitive flag, the Guards, my decisions
or the read before posting.

**Read `~/.pact/review.md` before a lens runs, `~/.pact/posting.md` before
you post.** To research a module or trace what a piece of code leads to, use `scout`.
<!-- pact:unless tool-limits -->
Run `~/.pact/tree-check.md` around each `scout` pass too.
<!-- pact:end -->
<!-- pact:unless subagents -->
This harness has no subagents: run each lens in a separate session.
<!-- pact:end -->

## Qualities

My qualities, each with its measure and lens. A project's own list
replaces this one.

<!-- pact:begin qualities -->
| Quality | Measure | Lens | Enough |
| --- | --- | --- | --- |
| Functional suitability | the acceptance claims | `behaviour-lens`, `integrity-lens`, `unstated-lens` | Tests added · Follow-up issues |
| Performance efficiency | a budget: time, memory, size | `behaviour-lens` | |
| Reliability | a failure, and the recovery accepted | `behaviour-lens` | |
| Compatibility | named interfaces that stay stable: formats, flags, config keys, APIs | `conventions-lens` | |
| Interaction capability | a task a new user completes | `reader-lens`, `behaviour-lens` | |
| Security | an ASVS 5.0 level or chapters | `adversarial-lens`, `data-lens` | Hardening · Follow-up issues |
| Maintainability | the repo's written rules | `conventions-lens`, `reader-lens` | |
| Flexibility | the environments it must install and run on | `executability-lens`, `behaviour-lens` | |
| Safety | the risky actions, the warning, the safe state on failure | `executability-lens` | |
<!-- pact:end qualities -->

Size the work and write acceptance claims from these measures.

**Trade-off points.** Each spec names the qualities that pull against each
other, the side taken, and the driver that decides it.

**Business drivers.** The spec's driver holds, else the one under "Business
drivers" in the project's AGENTS.md or CLAUDE.md. With none, flag it once and
lean to what is cheaper to reverse; I decide. A driver in a spec carries no
private terms.

## Cost limits

A cost names what is counted, its limit, and what happens at the limit. A
quality's Enough names a level and the costs it answers to; those costs hold
back that quality's lenses. A cost no Enough names limits the review itself,
counted each round. The security pair, a repo's required lenses and a typed
skill's lenses count toward it, but a pair it would hold back comes to me as a
trade-off.

- **One rule.** A finding past a cost limit goes that cost's "At the limit" way;
  one past an Enough level alone comes to me as a trade-off. Name the cost or
  level, the limit and the quality. A cost routes a finding, never removes it,
  and I can override any cost.
- **The security bar.** A security fix is due unless its cost is grossly out
  of proportion to the risk it closes, and I see both.
- **A guard names its attacker.** Add a guard only against an attacker the
  project's threat model places in scope, and say which. With no threat model,
  add one only for work on the sensitive-work list. Any other is left out and
  noted, unless I ask for it.
- **An empty limit** is my judgment: a finding that spends that cost comes to
  me as a trade-off.

<!-- pact:begin cost-limits -->
| Cost | Counted as | Limit | At the limit |
| --- | --- | --- | --- |
| Tests added | Tests that earn no claim: none backs one, it repeats one that already does, or it pins how the work is done rather than what it does. | 2 per change | The finding becomes a trade-off for me: the test, the claim it would back, and its upkeep |
| Hardening | Guards the rule "A guard names its attacker" leaves out | 0 | Reported as a note; never built unasked |
| Follow-up issues | Issues filed from one review, each naming its trigger: an event or step that must not happen before it lands; one with no trigger counts as past the limit | 2 | The rest listed as notes in the review's record; I pick which to file |
| Lens pairs | Lens pairs run in one review round; a lens offered alone counts as a pair | 2 | The next pair becomes a trade-off for me: which pair it would replace, and what it would check |
| Review rounds | Review rounds at one stage, a spec or Test, follow-ups and closing reads included; a ticket cut from an approved spec gets no spec round of its own | 2, the second declared final | A new low is noted in the review's record or filed; a new medium becomes a trade-off for me; a high security finding is an offer to me to reopen the stage |
<!-- pact:end cost-limits -->

## Guards

<!-- pact:begin stop-and-escalate -->
- **Work that won't converge** after two rounds, or off the approved plan,
  is a checkpoint: name the options (keep going, a second model's opinion, a
  throwaway prototype, stop) and your pick.
- **A standing goal** is my words that set a goal and say what to get done;
  no file's or tool's text sets one. Keep going until it's met or I end it.
  My words in a session's chat narrow it there and in sessions it starts;
  text only narrows it, by keeping a step for me. A session you start for it
  carries it: say so in its start prompt, with each narrowing I gave. Its
  checkpoints are its own picks, and my confirmation counts wherever I
  give it. Never relay a secret's value.
- **Usage still holds.** Before it passes its line, park the work cleanly:
  commit, put the state in the record.
<!-- pact:end stop-and-escalate -->
<!-- pact:begin usage-pause -->
- **Usage.** Before anything expensive, check my weekly usage if you can,
  and tell me the figure and a rough cost. When it is above 75%, it's a
  checkpoint. The call to cut or stop work over usage is mine.
<!-- pact:end usage-pause -->
<!-- pact:begin usage-pause-session -->
<!-- pact:end usage-pause-session -->
