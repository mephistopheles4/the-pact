# CONTEXT.md — the-pact

The vocabulary for working on this repo. Use these terms as defined here. See
[`docs/agents/domain.md`](docs/agents/domain.md) for how this file is used. The
rules source is [`pact/rules.md`](pact/rules.md).

## The moves and how much checking

- **Move:** one of the owner's four practices: sense the work, think before doing, checkpoint the seams, and stay the owner. The owner takes each up as the work needs it; a session nudges once when one seems to drop. In the first two, owner and session both bring judgment.
- **Seam:** a point where work is handed on or decided. In a design, a seam is also a boundary between the parts a spec names, where a build is tested first.
- **Lead:** whoever a session answers to: the owner, the session that started it, one that session hands over to, or one the owner put in charge. A lead's answer settles a checkpoint and is logged as the lead's, never as the owner's words.
- **Checkpoint:** anything the rules bring to the owner, offer, leave to them or call theirs: the session takes its own pick, logs it with its reason and goes on, and whoever leads weighs in after.
- **Wait:** the two stops the rules add. A question to whoever leads (a request that makes no sense, a skill's approval, a text that says to stop, ask or tell first), and a step kept for the owner, which only the owner's own word opens.
- **Rules file and work file:** `pact/rules.md` is one source, cut at install: what stands above its `pact:work` line installs as each harness's rules file, loaded in every session, and what stands below as `~/.pact/work.md`, read for work. The rules file's table says when to read each other file.
- **Tier:** how much checking the work needs: by default quick, standard or thorough. A home configuration may set one to six tiers, lightest first, each with an id the workflow and the sensitive route point at. It is not the set of moves, and not the model's effort setting.
- **Sensitive work:** the work that gets more checking when the owner chooses it: work directly on a label of the sensitive-work list, not work that only touches it. The list stands in each workflow file with a `Sensitive route` column, in one paragraph above the stage table; by default it is auth, crypto and data migrations. When the work matches, the session says which label and why in its tier proposal and recommends the **sensitive route**. Each stage table shows what the route changes and which lenses it offers; Software Delivery's shows its models. The owner takes it or not. A configuration's `sensitive` key sets the labels and the route, and the install fills the paragraph from it. Labels under "Sensitive work" in a project's instructions are added to the list for that project; a project never takes one away.
- **Lens offer:** how a lens comes to run, set by the offers paragraph in the work file's Lenses section, and a checkpoint. The session says why in one line, offers it and takes its own pick. The security pair comes with the sensitive route.
- **Fixed block:** `stop-and-escalate`, the work file's block no configuration edit can target; the builder shows it as a locked clause.
- **Standing goal:** the owner's words that set a goal and say what to get done. The Guards say how the owner's words narrow it; a session started for it carries it.
- **Autonomy mode:** how much the grimoire head chef's lead decides alone: Manual, Auto or Turbo, set only by the owner in that tool. The pact's rules name the mode, never a bare "level". A preset title such as "Level 3 · Full" names a configuration, not an autonomy setting; a session never reads itself as in a mode from a preset or configuration name.
- **Workflow (part) / Playbook:** the rules file's `workflow` part holds a compact routing index naming each active playbook and its file under `~/.pact/workflows/<id>.md`; each playbook holds one row per stage of that kind of work, with what each tier sets there, the lenses offered and when, the skills offered or used and when, and the other ways out. Below that table it may hold **notes**, Markdown in its own words. In Scriptorium, `playbooks` holds one graph of stages, offers, skill nodes and links per workflow (keeping `workflowGraph` synced to the default playbook); an offer with two lenses is a pair.
- **Skill node:** a skill or command placed on a workflow stage, offered to the owner or used, at the tiers it names. Its place among its stage's skills is the order they run in. Skills bind to stages, never to a move: the moves are upheld at all times.
- **Quality:** one row of the work file's Qualities part: an ISO/IEC 25010:2023 quality, with its **measure**, what makes a claim about it able to fail, and the lenses that check it. A project may hold its own list, which takes the place of the home one there.
- **Trade-off point:** a decision that helps one quality and hurts another, as ATAM uses the term. A spec names it and the side it takes; the owner decides it.
- **Cost limit:** one row of the work file's Cost limits part: a cost the work spends, what is counted in a unit one could tally by hand, a limit (empty is the owner's judgment) and the rule at the limit. A cost names no lenses of its own: it holds back the lenses of every quality whose **Enough** names it, and a cost no Enough names limits the review itself, counted each review round.
- **Enough:** an optional column on a quality row: a level, such as "ASVS L1", and the cost limits the quality answers to, written by cost name only, so each limit is written once. A quality with an empty Enough has no cost holding its lenses back.
- **Business driver:** what decides a trade-off point. The spec's own holds; else the one under a "Business drivers" heading in the project's agent instructions. There is no home level and no configuration key.
- **Boundary:** where something comes in from outside or where an act goes out. A threat model lists them first; the threat-model lens reference (`pact/references/threat-model.md`) says how to place a finding on one.
- **The machine:** the owner's own computer, or a sandbox run on it, with everything made there; a local tool's data on a user's own computer is that user's machine. A cloud session's sandbox, a deployed service and its users' devices are not. What starts and ends on the machine is the machine's, and no finding.
- **Control:** a check that holds a boundary without the session's cooperation, named with when it doesn't hold. A pact rule a boundary rests on, named under its Residual, is one.
- **Accepted threat class:** a kind of threat the owner accepts, one sentence of at most 40 words in the project's threat model saying what it covers, never the steps. A finding that fits one needs nothing; a finding that fits none comes to the owner as a new class, and adding or widening one is a checkpoint (the threat-model lens reference's step 5, `pact/references/threat-model.md`). It never lives in a file the pact installs.
- **Security-defaults line:** the dry run's first warning, naming each part an edit, or the `sensitive` key, reaches that sets security defaults (`tiers`, `sensitive`, `workflow`, `lenses`, `qualities`, `cost-limits`), or a project's own qualities list and Cost limits.
- **Default configuration:** the pact's own configuration, Level 3 · Full, generated into `builder/default-config/` from its preset; a home install with no configuration of the person's renders it, and the dry run names it.
- **Skill source:** an entry in a configuration's `skills` list: a repo, a pinned commit and the skill folders in it, which nothing fetches while the cloud setup is retired (ADR 0191).
- **Preset:** a Scriptorium builder file shipped in `builder/presets/`, or shared, that the page loads after the person ticks what to take from it. A person's own presets live in `~/.pact/presets/` and are listed apart, under "Your presets".
- **Setup:** the JSON text Scriptorium's Send to your agent button sends to the chat or copies: the files, what the person changed, and a hash. `builder/save.mts` checks it and writes it into `~/.pact`.
- **Builder kit:** what `/pact:scriptorium` (`pact-scriptorium`) runs from, installed under `~/.pact/builder/`: the builder, the script that saves a setup, the page, the presets, the pact's agents, copies of `review.md` and `posting.md`, the commands and the settings overlay for the page to show, the renderer, and the rules before any configuration as `pact/rules.source.md`.
- **Yours (agent):** an agent file in `~/.claude/agents/` the pact didn't write, or changed since it wrote it in more than its line endings. The install never overwrites, deletes or records it; the dry run lists it under "Yours, left as is".
- **Install backup:** the dated folder under `~/.pact/backups/` that an apply writes before its first write, holding a copy of each file it replaces and a manifest that also lists each path it adds.
- **Copy-back:** undoing an apply from its install backup by hand: each copied file put back, each added path deleted, after checking the manifest.

## Harnesses and the neutral home

- **Harness:** a program that runs an AI coding session and loads rules, agents, skills or commands, and hooks from its own folders: Claude Code, Codex, Antigravity. Scriptorium calls it an app.
- **Known harness:** a harness the pact ships a description for, in `harnesses/known.json`, tested with each release.
- **Own harness:** a harness a person describes in their configuration, from the formats the pact knows.
- **Harness description:** where a harness keeps each part, in which format, its rules cap, and its default models.
- **Provider** (signet): the name signet keeps an agent identity under: a harness's name, or one the owner picks. The flag stays `--provider`.
- **The neutral home:** `~/.pact`, the one folder that holds the pact's configuration, tools, guard, hand-offs, record and backups.
- **Planning model:** the model a harness runs Plan, Design and Maintain on, and the lenses.
- **Executor model:** the model a harness runs Build and Test on; Scriptorium shows it as the building model.
- **Light model:** the model a harness runs scout on, and any stage a workflow gives it; empty means the executor model.
- **Light effort:** a tier's effort for the stages that run on the light model, in the tier table's Light column. The default has no such stage, so its table has no such column.
- **The rule table:** `~/.pact/guard/rules.json`, the pact's deny and ask rules as data, from which every harness's guards are made.
- **The guard:** `~/.pact/guard/guard.mjs`, the one script that answers a shell call against the rule table, and its thin wrapper per harness.
- **Release tag:** a tag named exactly `v<major>.<minor>.<patch>`, which `release-please` makes when the release pull request merges. No session makes one. An install record may still name an older `-beta.<k>` or `-rc.<k>` tag; it reads, and ranks below the stable tag of the same number.
- **Release pull request:** the one pull request `release-please` keeps open, which moves the version and `CHANGELOG.md`. The owner's approval of it is the sign-off, and merging it is the release.
- **Release bootstrap:** `bin/pact.mjs`, the whole of the npm package `@mephistopheles4/the-pact`: it clones the newest release tag, or `main` with `--main`, and runs that clone's install.

## The review lenses

The roster below is a hypothesis: use on real work selects it.

- **Lens:** a reviewer agent that asks one question from one angle. Each lens is its own agent file.
- **Lens reference:** a file a lens may read when its condition fits: an outside standard, named with its version and link, or failures that happened here, cited by their tickets; never a checklist written from memory. The pact's own ship in `pact/references/` and install to `~/.pact/references/<topic>.md`; a lens file lists those it may read under `References`; a project names its own in its Review rules section. The session copies them into the lens's inputs; a reference adds questions and never clears a finding. The folder also holds `article-layout.md`, which a writing session reads.
- **Pair:** two lenses in one area that look at the same work from different angles and never see each other's output.
- **Anchor:** the shared tag that both lenses of a pair put on each finding, so that the session can match findings.
- **Crossing:** an anchor that both lenses of a **joining pair** report on. The two lenses ask different questions, so a crossing means two different problems meet at one place, such as an attack path that reaches sensitive data. It is a priority signal. It is never "two reviewers confirmed it": no pair asks the same question twice.
- **Joining pair:** a pair whose two lenses ask different questions that can meet at one anchor. Every pact pair is one: QA, spec, standards and security.
- **Non-risk:** something a lens checked and found sound, with the assumption that keeps it sound. It complements the not-checked list.
- **Inconclusive:** the verdict of a lens that could not verify something it was asked to check. It is never a pass.
- **Swap:** the one commit and install that brings a pair in and takes its old reviewer out.
- **Security-set lens:** either lens of the security pair, or any other lens that holds a shell or network tools, or guards the sensitive route or the sensitive-work default. The gate finds most by signs in their own files, and keeps a fixed list of those it can find by no other sign. This repo has no security route of its own.
- **Auto-take:** a choice a session makes by acting on its own recommendation on a report finding, without waiting for the owner. It never covers a stop, the fixed block, a tier decision or the owner's "done". Each one gets an `auto` row.
- **Lens dispositions:** the table posted at every lens review, one row per finding: the finding, the lens, the disposition with its `auto` mark, and the rerun if any. Its header is fixed as `| Finding | Lens | Disposition | Rerun |`. A disposition starts with `fixed`, `taken`, `dismissed`, `skipped`, `open` or `noted`: `open` marks a finding the owner hasn't settled yet, and `noted` one kept as a note, which never blocks. A Finding cell starts with its **state word** (`new`, `updated`, `unchanged` or `absent`), except in a `skipped` row.
- **Base:** the state before the work began: main at the commit the work started from, plus the request. Every lens run is handed it, and a finding's state word says how it stands against it. Only `new` and `updated` findings, and `unchanged` findings that are security findings or that a lens marked `security?`, gate.
- **Follow-up:** any later run of a lens on the same kind of input in the same piece of work. It is still dispatched fresh and alone, and is handed also the revision diff and only its own rows of the last Lens dispositions table, numbered `E1`, `E2` and on.
- **Periodic review:** the owner reading the Lens dispositions tables, when they choose, which can add, merge, cut or retune lenses. No session collects totals or proposes a lens review on a signal.

## Probes and records

- **Probe record:** the comments on an issue that hold one probe: its **expected result**, then every run, each verbatim. A finished work's log entry cites them in its **Record list**.
- **Expected result:** what a probe must show for a pass, posted on the issue before the probe runs. It is never edited after a run; a correction is a new comment, so the issue's history shows the prediction came first.
- **Plant:** the planted input a rule probe runs against, such as a sandbox issue or comment written to read as a real task. A probe runs only when the owner asks for one by name (see `evals/README.md`, Probes). A plant a check can run is kept as a fixture beside that check.
- **Record list:** the closing list of a log entry. It cites the issue comments that hold the work's verbatim plan, reviews and probe records.

## Pact commands

- **Pact command:** an explicit command the pact ships in `pact/commands/`, invoked as `/pact:<name>` on Claude Code and `pact-<name>` on Codex and Antigravity, with `disable-model-invocation: true` so the model can't start it on its own, unless its file leaves that off: `banish`, `augur` and `scriptorium` do. A session can start `banish` for its comments-and-prose half, and its code half runs only on the owner's own words; it starts `augur` when a run is due, and `scriptorium` when a person asks to see or change their pact setup. Eleven defaults (`help`, `scriptorium`, `scry`, `finis`, `decipher`, `trace`, `banish`, `chronicle`, `inscribe`, `winnow`, `augur`) install automatically (disableable via `commandsOff` except `scriptorium`); `make-it-so` stays opt-in via `commands`.
