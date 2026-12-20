# Why each rule is in the pact

The pact states only what nothing else covers. Each rule in the rules
file, as rendered from the default configuration with both pact tools on, has
a row here naming the gap it covers that no other guardrail does: not Claude
Code's harness, and not the pact's own threat model, poster, cleaner, gate or
hooks. A rule nobody can write a row for is a duplicate and goes. A rule the
threat model names as one of its controls never counts as covered by it,
since the threat model relies on it.

A rule is each `##` section, and each paragraph or list item that opens with
bold text, named by that text. The renderer's configuration notice is not a
rule. A plain paragraph or a table row has no row of its own: its section's
row carries its reason, and review checks it (`AGENTS.md`, Reviewing a change
here). Where a row says "the owner's", the gap is that no tool can know the
owner's own choice.

This file is never installed.

| Rule | Gap no other guardrail covers |
| --- | --- |
| The moves | The owner's own practices, which an agent takes up with its own judgment and helps the owner keep. No tool knows how the owner works. |
| Sense the work | Sizing, a search for existing solutions before an experiment on an unknown target, a bug traced before any fix, and one line from either side before it starts when the work looks risky or a request looks misread. The harness confirms risky actions, not wrong ones, and no tool can tell a misread request from a sound one, and nothing else sends an agent to look for what already solves an unknown before it builds its own. |
| Think before doing | An intent clear enough to defend, which rules, numbers and latest words serve, with a risky route mitigated within the qualities and cost limits. No check can test that, or tell a correction to weigh from one to follow to the letter. |
| Checkpoint the seams | It weighs hand-offs and decisions, not only tool actions, by how hard each is to undo. The harness's confirm-first rule covers tool actions only. |
| Stay the owner | What counts as evidence: checks that could have failed. A passing check is all a tool reports. |
| How the agent helps | What stays the owner's, and where the record's and the tools' how-to lives. |
| Checkpoints | What the rules keep for the owner is the session's own pick, logged and flagged, so work runs on and the owner reviews after; the pact adds no stop of its own, and the harness's permission prompts and blocks still stop a session. A skill's text can tell a session to wait for approval, and no other guardrail says that stop doesn't hold. Nothing else logs it or pins a merge to its head. |
| Easy asks | A lead in the head chef's Auto mode holds each checkpoint for the owner's word, and no other guardrail names the few local steps no one holds, or keeps an install apply, a loosened control, a secret, an identity or a send off the machine out of them. |
| Show your place | No harness narrates pact workflow picks, stage changes, skill or lens starts, or checkpoint picks live in chat before acting, while keeping checkpoints non-blocking. |
| Nudge once | How much to remind the owner of a dropped move. Nothing else knows the moves. |
| Keep the record | Points to review.md's Posting section, which no tool loads, and says where the record is: the work's record, else chat. It holds the record's rules: no tool keeps the owner's words, so without the quote a paraphrase becomes the intent; and the read-back, not a listed set of items, sets the work's edge and its acceptance, which no check reads. |
| Post through the poster | Says the tool is on, and points to what it can't check, in review.md: the scratch folder, deleting the file after, not working around a refusal. |
| Remove worktrees only through the cleaner | It can't tell the owner's yes: each removal is a checkpoint (the Safety quality; `AGENTS.md`, Reviewing a change here). The line names the command: a lead may run a cleaner only when the user-level rules name its program, and the bare line named neither. |
| Use your pinned GitHub App | While an agent app is pinned, a plain `gh` finds the pact's placeholder login and returns 401 on purpose. No other tool tells a session on turn 1 that the 401 is expected and to take the app route without asking, or names the one form gh runs in, `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`, that git to github.com already runs as the app, and that posts go through the poster. In Antigravity, which has no environment of the install's, the guard denies a bare `gh` or `git`, and only the rule gives the two literal forms that pass, with the agent gitconfig's path written out; without it, sessions stall on the 401 or find the forms only from a guard's refusal. |
| Secrets through signet | No other guardrail tells a session that signet exists, or keeps it from asking the owner to paste a secret; the guard stops only a direct `pass-cli` or `op` call. Nothing tells a session where a secret the owner hasn't saved yet goes, so it would ask for the value; the rule sends it to the agent-only vault in the password manager `signet.mjs status --provider <p>` names, which signet then reaches. The text names no manager, because a provider's manager lives in the store, from the token it holds, and two providers may use different ones. |
| Offer setup once | Nothing else tells a person, in the project that lacks them, that `/pact:inscribe` writes its threat model and Business drivers: the install's closing line shows once and names no project. The line in `~/.pact/projects.txt` comes before the offer, so a session that can't write it stays silent and the offer doesn't repeat. |
| How much checking | The tiers, the sensitive route, and the effort line. A session is told its model but not its effort. The tables name roles and one line names the harness's models for them, since no harness maps a role to a model. Dropping `input validation` from the unconfigured default list, requiring each label on that list to be read narrowly and literally (direct work on that surface, not tangential local logic), and matching only on that list stops sessions from widening unrelated local work into thorough security runs; the gate and threat model guard files, not tier routing inside a session. The route builds on the executor model at medium, as the default configuration does, so the rules text and Scriptorium give one answer. No tool knows what else is sensitive in one project, so its instructions may add labels. They can't take one away, since a cloned project's file should not switch a check off. |
| For `<effort>`, take the effort the tier table gives (the models line) | A model named with `<effort>` is no name a session can use, and no harness reads the effort from the tables. |
| Workflow | The owner's stages and which lens goes where. No tool sequences the work. |
| Pick a playbook | Keeps the rules file compact with a routing index while instructing every session to load the matching `~/.pact/workflows/<id>.md` file (or use inline `blocks/workflow.md` overrides directly), apply cross-cutting rules (`The moves`, `How much checking`, `Cost limits`, `Guards`), stop on missing playbooks, and discover `/pact:scriptorium` and chat workflow creation; no harness routes tasks across playbooks. |
| A skill I can't invoke | The harness blocks invoking a skill with model invocation off, and a plugin skill can be missing from the session's list; without the rule the stage stalls or the skill is skipped silently. Naming the skill in the active playbook's workflow is the owner's consent to run it. |
| Skill order | Several skills can share a stage, and nothing else says which runs first, or what a skipped skill, or one that runs with another, does to the order. Without the rule a session picks its own order, and a skill meant to shape the next can run after it. |
| Lenses | The lens roster: the owner's choice of reviewers, which no tool holds. Where a harness has no subagents, it says each lens runs in a session of its own, which no harness arranges. |
| Lenses are offers | An offer is a checkpoint, answered by whoever steers the session: the owner, or the grimoire head chef's lead in Turbo mode. |
| Before you run a lens or post to the record, read `~/.pact/review.md` | Points to the procedure, which no tool loads. |
| Use scout for module research and code tracing | No harness or guardrail routes code lookups to a helper whose job is to find and report source evidence. |
| The tree check (`review.md`, Running a lens), and the rules line sending `scout` to it | A harness that can't hold an agent to its tools leaves a lens or `scout` able to write. Nothing else notices what one changed, git's config and hooks included. It only detects; nothing undoes it. It catches an agent's mistakes, not a hostile agent. It runs as printed, since a session that rewrites it runs a check nobody reviewed. A `scout` pass may run with the procedure unread. |
| The placement call's bound (`review.md`, the threat model, step 2) | Outside text in a caller's `state` can steer a decision model to a confident wrong placement. Nothing else compares its answer with the session's own, or stops a finding being dropped on it. |
| The coverage hint (`review.md`, Handling the reports) | No hook or tool puts the hint beside a finding, so only the rule does. It also holds what the threat model relies on for a `jev` send, the finding file read before it goes and at most ten a round, logs one checkpoint line a round for what goes to `jev`, since a listed repo's sends log none per call, and keeps the hint out of every sort, disposition and route, which no tool reads. |
| What my words answered, Where my words go, and A post without my words (`review.md`, Posting) | Words such as "yes" mean nothing to a reader who never saw the chat. The poster renders the offer, but it can't judge whether words stand alone, whether an offer is word for word, or whether the owner asked for a post without them. It writes to GitHub only, so on Linear nothing but the rule holds the order and the labels. |
| The poster, with an agent app pinned (`review.md`, Posting) | The guard and the placeholder login stop a write that isn't the app's, but nothing tells a session which writes are: the poster, or `gh app-auth exec`. The poster refuses a post whose `as` isn't the pinned bot, and only the rule says to set it before the refusal. `@me` resolves to the app, which can't be assigned, so only the rule says to name the owner's login when assigning. |
| Stacked pull requests (`review.md`, Posting) | `gh pr merge` refuses a stacked pull request, and `gh stack` opens a menu unless it gets flags. Nothing ties a stacked pull request's ready mark or its tracker state to the rest of its stack, so one can go ready, or merge, while another is still in Test. An owner's approval carries to a rebased head, since the owner gives an approval only when it should hold for later heads, and the stack's review carries with it because the new heads' checks run again; no tool says so, and an agent would otherwise ask again. With an agent app pinned, the commands run inside `gh app-auth exec`, which no tool names for `stack`. In Antigravity git runs as the app only in its rules file's form, and a `stack` command that pushes would run git outside it, so each branch is pushed first; nothing else says so. No tool says to stack approved, ready pull requests, independent ones included, or why (CI on the whole stack in parallel, one merge for all); without it an agent merges them one by one or asks the owner each time. |
| Qualities | The owner's quality list, with the lens that checks each. No tool measures them. |
| Trade-off points | What a spec must record about trade-offs. No tool reads a spec. |
| Business drivers | Which driver decides, and the default when none is written. No tool weighs a trade-off. |
| Cost limits | What review may spend, and what happens at each limit. The harness meters usage, not review; keeping stage reopens on a high security finding as an owner offer avoids an unbounded session loop that neither the harness nor the gate caps. |
| One rule | No finding is dropped silently at a limit. Nothing else routes findings. |
| The security bar | When a security fix is due. No tool weighs a fix's cost against its risk. |
| A guard names its attacker | Which new guards get built. The threat model says who is in scope, but nothing ties a new guard to it, and sessions add guards that stop nobody. It sits outside the Cost limits table because a saved copy of the table would freeze it. |
| An empty limit | Who decides an unset limit. Nothing else would. |
| Guards | The calls the owner keeps, as logged picks, beyond the harness's confirm-first. |
| Work that won't converge | Two rounds without converging, or off the plan, get the options named and a pick. No tool counts rounds. |
| A standing goal | What sets one, and that a session started for it carries it. The harness's goal command only keeps a session going. |
| Usage still holds | A goal parks the work before usage runs out. The harness doesn't. The usage hook gives the session the figure once it passes a line; the rule still says what to do with it, park the work, which no hook can. |
| Usage | A checkpoint on weekly usage. The harness has no such line. |

## Waiting on CI

[Gate tests](agents/gate-tests.md#running-the-gates-tests) bounds how a session
waits on CI. Every session on one `gh` login shares its hourly REST quota,
`gh run watch` refreshes every 3 seconds by default, and once the quota is
spent no session on that login can read CI runs, jobs or logs until it resets.
An agent app's installation has a quota of its own, which every session on
that app shares. Nothing paces a watch, and nothing checks the quota before a
call.

## What no read looks for

No read before a post looks for a path on this machine ([ADR 0143](adr/0143-no-read-looks-for-this-machines-paths.md)). A user or host name, inside a path or on its own, a home path or a settings name is not a personal detail for the read before a post or a commit ([ADR 0145](adr/0145-record-mode-writes-the-output-as-printed.md)). A rewrite of that read adds no path item.

## The ask rule on typing into your terminal

The install adds one permission ask rule while Claude Code is in,
`mcp__terminal__run_in_terminal`, so Claude Code asks you before each call
([ADR 0194](adr/0194-the-install-asks-before-an-agent-types-into-your-terminal.md)).
That tool, Claude Desktop's, types a line into your own terminal tab, where it
runs as you, with your `gh` login, outside the agent identity. The pact's guard
hooks match only `Bash`, `PowerShell` and `Agent`, and its deny rules name only
those tools, so none of them sees the line. An ask rule beats an allow rule and
auto mode's classifier, so a past "always allow" doesn't skip the prompt either.
Whether Claude Desktop routes this tool through `settings.json` permissions is
not documented, and is checked after the install by one call.
