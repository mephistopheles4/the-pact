# Why each rule is in the pact

The pact states only what nothing else covers. Each rule in the rules
file and the work file, as rendered from the default configuration with both pact
tools on, has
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
| Sense the work | Sizing, a search for existing solutions before an experiment on an unknown target, a bug traced before any fix, and one line from either side before it starts when the work looks risky. The harness confirms risky actions, not wrong ones, and nothing else sends an agent to look for what already solves an unknown before it builds its own. Nothing sequences removal before construction in an ordinary change either: `/pact:augur` lists subtractions first only after the fact, when a run is due or the owner types it, and fixes nothing, and the Hardening and Tests added costs cut only speculative guards and tests, not dead code, a stub or a second way to do one task. |
| Think before doing | An intent clear enough to defend, which rules, numbers and latest words serve, with a risky route mitigated within the qualities and cost limits. No check can test that, or tell a correction to weigh from one to follow to the letter. When a lesson comes up a second time in a working session, nothing sends the session to a check, a type or a script in place of one more instruction line, or removes the instruction once structure holds the lesson: `/pact:augur` ranks fix levels only when it runs, after the fact, and fixes nothing. |
| Checkpoint the seams | It weighs hand-offs and decisions, not only tool actions, by how hard each is to undo. The harness's confirm-first rule covers tool actions only. |
| Stay the owner | What counts as evidence: checks that could have failed. A passing check is all a tool reports. |
| How the agent helps | What stays the owner's, and where the record's and the tools' how-to lives. |
| Who leads | No harness says whose answer a session takes, and a lead's skill can't settle it from its side, so a member waits for the owner on a question its lead has answered. |
| Checkpoints | Where owner and session combine their judgment: a call is taken, logged with a reason and reviewed after, and whatever the rules bring to the owner is one, so no wording reads as a wait. A skill or the owner may make the session more autonomous. |
| What waits | The stops the rules add, listed. Without it a session waits on wording such as "ask me", or goes past a request that makes no sense; no harness tells a question a lead can answer from a step only the owner's word opens. |
| Judgment first | A rule followed against its purpose does the harm it was written to stop, and no check can see that. Saying which rule and why keeps it reviewable. |
| Show your place | No harness narrates pact workflow picks, stage changes, skill or lens starts, or checkpoint picks live in chat before acting, while keeping checkpoints non-blocking. |
| Show who is on it | No harness sets a session as the agent on its item. A project's own guide may be missing, or may ask for this only when a session claims an item, so a session handed one already assigned or in progress never does it. The rule stands in the work file, read as work starts; posting.md is read only at the first post, which can come after the work. |
| The project's own settings | Only Claude Code loads a project's `.claude/rules`. Without the line, a Codex or Antigravity session works under the person's looser figures and lists, and nothing says so. |
| Nudge once | How much to remind the owner of a dropped move. Nothing else knows the moves. |
| Keep the record | Points to posting.md, and says where the record is: the work's record, else chat. It keeps the read for secrets and personal details in every session, since posting.md may not be loaded. posting.md holds the record's rules: no tool keeps the owner's words, so without the quote a paraphrase becomes the intent; and the read-back, not a listed set of items, sets the work's edge and its acceptance, which no check reads. |
| Post through the poster | Says the tool is on, and points to what it can't check, in posting.md: the scratch folder, deleting the file after, not working around a refusal. |
| Remove worktrees only through the cleaner | It can't tell the owner's yes: each removal is a checkpoint (the Safety quality; `AGENTS.md`, Reviewing a change here). The line names the command: a lead may run a cleaner only when the user-level rules name its program, and the bare line named neither. |
| Use your pinned GitHub App | While an agent app is pinned, a plain `gh` finds the pact's placeholder login and returns 401 on purpose. No other tool tells a session on turn 1 that the 401 is expected and to take the app route without asking, or names the one form gh runs in, `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`, that git to github.com already runs as the app, and that posts go through the poster. In Antigravity, which has no environment of the install's, the guard denies a bare `gh` or `git`, and only the rule gives the two literal forms that pass, with the agent gitconfig's path written out; without it, sessions stall on the 401 or find the forms only from a guard's refusal. |
| Secrets through signet | No other guardrail tells a session that signet exists, or keeps it from asking the owner to paste a secret; the guard stops only a direct `pass-cli` or `op` call. Nothing tells a session where a secret the owner hasn't saved yet goes, so it would ask for the value; the rule sends it to the agent-only vault in the password manager `signet.mjs status --provider <p>` names, which signet then reaches. The text names no manager, because a provider's manager lives in the store, from the token it holds, and two providers may use different ones. |
| Test runs through athanor | No harness knows that a repo has athanor set up, or that several sessions testing at once can crash the machine. The line says what to do with Docker off, because whole suites then ran on the machine unseen, and overloaded it. It allows one test file there, so a missing Docker doesn't stop all work. A run that was too slow or too big stays off the machine too: repeating it there is the crash athanor prevents. |
| How much checking | The tiers and the effort line. A session is told its model but not its effort. The tables name roles and one line names the harness's models for them, since no harness maps a role to a model. |
| Sensitive work (the paragraph above each workflow file's stage table) | No tool matches work against the owner's labels, and the stage table's Sensitive route column doesn't say when the route applies or which tier it counts as. "Work directly on them" stops sessions from turning unrelated local work into thorough security runs; the gate and threat model guard files, not tier routing inside a session. No tool knows what else is sensitive in one project, so its instructions may add labels. They can't take one away, since a cloned project's file should not switch a check off. It stands in the workflow files because only a workflow with the route can use it. |
| For `<effort>`, take the effort the tier table gives (the models line) | A model named with `<effort>` is no name a session can use, and no harness reads the effort from the tables. |
| Where a table cell names a harness, take the effort given there (after the models line) | Harnesses run different models, so one effort doesn't suit all of them, and no harness reads the table. Without the sentence a session takes the cell's first effort, or can't tell what the brackets mean. Only a harness a table names gets it. |
| When you start an agent, set its Model (Antigravity's rules, after the models line) | Antigravity ignores the model a session names for an agent whose file has a model line, and that line takes only its old short names. So the file holds none, and without this line each agent runs on the session's model. |
| Where to go next | No tool loads a rules text by situation, and the same table keeps a plain question out of any workflow. |
| Doing the work | Says when the work file applies. |
| Playbook | No harness sends a task to a playbook, or says what to do when one is replaced by an inline table. |
| Skills | Several skills can share a stage, and nothing else says which runs first, or what a skipped skill does to the order. The harness blocks invoking a skill with model invocation off, and a plugin skill can be missing from the session's list; without the rule the stage stalls or the skill is skipped silently. Naming the skill in the playbook is the owner's consent to run it. |
| Lenses | The lens roster: the owner's choice of reviewers, which no tool holds. Where a harness has no subagents, it says each lens runs in a session of its own, which no harness arranges. |
| Lenses are offers | The session says why it runs or skips a lens, and a repository's required lenses hold. |
| Use `scout` for a wide search or a trace across many files, and do small lookups yourself | No harness or guardrail routes a wide search to a helper whose job is to find and report source evidence, or keeps a lookup that a few tool calls settle from starting one. |
| The tree check (`tree-check.md`, which `review.md`'s Running a lens sends a Codex session to), and the rules line sending `scout` to it | A harness that can't hold an agent to its tools leaves a lens or `scout` able to write. Nothing else notices what one changed, git's config and hooks included. It only detects; nothing undoes it. It catches an agent's mistakes, not a hostile agent. It runs as printed, since a session that rewrites it runs a check nobody reviewed. A `scout` pass may run with the procedure unread. |
| The placement call's bound (`references/threat-model.md`, step 2) | Outside text in a caller's `state` can steer a decision model to a confident wrong placement. Nothing else compares its answer with the session's own, or stops a finding being dropped on it. The cutoff holds only with this wording. |
| Doubt gets a second look, then an ordinary checkpoint (`references/threat-model.md`, step 5, and `review.md`'s Lens dispositions) | Without it a session hands the owner every finding it is unsure of. No tool can tell doubt from a new risk. |
| What my words answered, Where my words go, and A post without my words (`posting.md`, Posting) | Words such as "yes" mean nothing to a reader who never saw the chat. The poster renders the offer, but it can't judge whether words stand alone, whether an offer is word for word, or whether the owner asked for a post without them. It writes to GitHub only, so on Linear nothing but the rule holds the order and the labels. |
| The poster, with an agent app pinned (`posting.md`, Posting) | The guard and the placeholder login stop a write that isn't the app's, but nothing tells a session which writes are: the poster, or `gh app-auth exec`. The poster refuses a post whose `as` isn't the pinned bot, and only the rule says to set it before the refusal. `@me` resolves to the app, which can't be assigned, so only the rule says to name the owner's login when assigning. |
| Qualities | The owner's quality list, with the lens that checks each. No tool measures them. |
| Trade-off points | What a spec must record about trade-offs. No tool reads a spec. |
| Business drivers | Which driver decides, and the default when none is written. No tool weighs a trade-off. |
| Cost limits | What review may spend, and what happens at each limit. The harness meters usage, not review, so neither it nor the gate caps a review loop; a stage reopens for a high security finding once, and after that it is work that won't converge. No test that proves nothing new passes free, since nothing else counts them and each one is upkeep. A follow-up issue names its trigger, since filing one closes a round and nobody picks up an issue that has none. The security pair, a repo's required lenses and a typed skill's lenses count toward no limit, so the sensitive route's Test stage breaks none. |
| One rule | No finding is dropped silently at a limit. Nothing else routes findings. |
| The security bar | When a security fix is due. No tool weighs a fix's cost against its risk. |
| A guard names its attacker | Which new guards get built. The threat model says who is in scope, but nothing ties a new guard to it, and sessions add guards that stop nobody. It sits outside the Cost limits table because a saved copy of the table would freeze it. |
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
