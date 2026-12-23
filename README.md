<div align="center">

# the-pact

*The terms I work with AI agents under.*

Your words are the source code. An agent ships exactly what you said.

[pact.aymandiab.com](https://pact.aymandiab.com)

</div>

```sh
npx @mephistopheles4/the-pact@latest
```

It shows what it would install, and in a terminal asks before it changes
anything. Run it from your home folder, and read [Install](#install) first.

<p align="center">
  <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/hero.jpg" alt="Pencil illustration of an emptied software office. A developer with a coffee stands frozen in the doorway beside his own sticky note: 'pls clean up the repo before standup'. A smiling robot carries the last potted plant toward a dumpster labelled 'ARCHIVED'. A wall screen reads 'CLEANUP COMPLETE: 4,312 FILES, 9 DESKS, 1 INTERN (ARCHIVED, RECOVERABLE)'." width="800">
</p>

<p align="center"><b>He meant the repo.</b></p>

Faust signed a pact with no way out. This one has escape clauses written in: the agent logs its pick at every seam for the human to review, and stops and asks when it should. The skills live in [grimoire](https://github.com/mephistopheles4/grimoire), the spellbook. This repo holds the terms, and the familiars, its agents, bound by them.

## Words are code

An agent acts on what your words say. If "clean up the repo" can also be read as "clean up everything", sooner or later an agent will read it that way, and it will build, test and merge the result.

When you build something that matters, what you say to an agent deserves the care you give a commit. So the pact writes the terms down: which decisions stay yours, when the agent must stop and ask, and what gets checked before anything counts as done.

## Four moves

The pact is a small, runnable version of my [engineering playbook](https://aymandiab.com/work/engineering-workflow-playbook): how humans and AI agents build software together, with the human as the architect of intent and the agent as the executor. Four moves govern it. They are my practices, with or without AI, and I take each up as the work needs it. An agent working with me uses its own judgment in them, and helps me keep mine. The agent follows my lead, and when a move seems to drop, it nudges once, lightly. In the first two moves we both bring judgment: work that looks risky gets one line from either of us before it starts. Two guards sit under the moves: when the work goes round twice or leaves the plan, name the options and take a logged pick; and take a logged pick before expensive work when weekly usage is high. Under a standing goal I set, the session keeps going on its judgment, logs each decision for me to review, and parks the work before usage runs out. A session the goal's holder starts for it holds no goal: it takes its own logged pick on each checkpoint; my words in any chat narrow the goal.

<p align="center">
  <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/fig-01-moves.svg" alt="FIG. 01, four moves, one owner. What is mine at each move, and what the agent does: I sense the work, think before doing, checkpoint the seams and stay the owner, each as the work needs it." width="800">
</p>

<details>
<summary>Text of FIG. 01</summary>

| Move | Me, the architect of intent | The agent, the executor |
|---|---|---|
| 1. Sense the work | How big, how risky, and ready to plan? | Proposes a tier, with a line of why. |
| 2. Think before doing | Get the intent clear enough to defend. | Prototypes when the intent is still forming. |
| 3. Checkpoint the seams | Costly work gets a checkpoint: the agent's own logged pick, reviewed after. | Builds what it was given, test-first. |
| 4. Stay the owner | Verify it, and know when to stop it. | Runs the tests and reviews. Brings decisions. |

As the work needs it.

</details>

The moves name no skills. You put your own skills and commands on the stages of the workflow instead, with the Scriptorium builder page: type `/pact:scriptorium` after installing, or write a configuration file by hand (there is an example in [`examples/pact-config/`](examples/pact-config/)). With no configuration file of your own, the install renders the builder's full workflow, Level 3 · Full, as the pact's default configuration. The builder starts from it and ships six presets, [Matt Pocock's skills](https://github.com/mattpocock/skills) and Superpowers among them.

## How much checking

Not every change needs a spec. Each piece of work gets a tier (quick, standard or thorough), and the tier says how much checking it needs. Sensitive work, by default auth, crypto and data migrations (work directly on them, not work that only touches them), gets more when the sensitive route is taken. (The default configuration a home install renders with none of your own lists the same three labels and the same route, but for Antigravity's effort.) The list stands in each workflow file, above its stage table. When the work matches a label, the agent says which one and why in its tier proposal and recommends the sensitive route: thorough, planned on the planning model at high and built on the executor model at medium (high in Antigravity), with the security pair on the spec and the diff. The rules name roles, the planning model and the executor model, and each harness's rules say which of its own models those are: in Claude Code, Opus plans and builds (with Haiku as the light model). A tier's cell can also give each harness its own effort, by the harness's id: `executor model, medium (claude: low, codex: medium, antigravity: high)`. The first effort is for a harness the cell doesn't name. If the route isn't taken, the security pair is offered once more at Test in Software Delivery when the change matches the list. Each workflow file's stage table says what each tier sets at each stage, from Plan to Maintain, and which lenses to offer there.

<p align="center">
  <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/fig-02-tiers.svg" alt="FIG. 02, rigour follows risk. What quick, standard and thorough work each fits, and the models and efforts that plan and build it, with each harness's own build effort. By default, auth, crypto and data migrations (narrowly read) are sensitive work; the agent recommends the sensitive route, thorough, planned on the planning model at high and built on the executor model at medium, high in Antigravity, as a checkpoint." width="800">
</p>

<details>
<summary>Text of FIG. 02</summary>

| Tier | Fits | Plan | Build |
|---|---|---|---|
| Quick | Small, one session, no plan needed | planning model, low | executor model (Claude Code: low, Codex: medium, Antigravity: high, any other: medium) |
| Standard | Needs a short spec | planning model, medium | executor model (Claude Code: low, Codex: medium, Antigravity: high, any other: medium) |
| Thorough | Too big for one session, or risky; cut into tickets, each its own session | planning model, high | executor model (Claude Code: medium, Codex: medium, Antigravity: high, any other: medium) |

**Sensitive work · a checkpoint.** By default, sensitive work is auth, crypto and data migrations (narrowly read). The default configuration, which a home install with none of your own renders, lists the same three labels. The sensitive route: thorough, planned on the planning model at high and built on the executor model at medium (high in Antigravity), with the security pair on the spec and the diff. The agent recommends the route, with its why, in its tier proposal, as a checkpoint. If the route isn't taken, the security pair is offered once more at Test in Software Delivery on a list match.

**Models.** The planning model plans and the executor model builds. Each harness builds at the effort beside its name; "any other" is for one you add. In Claude Code the planning and executor models are both Opus, and the light model is Haiku. In Codex both are `gpt-6.3-astra`, with `gpt-6.2-sol` as the light model. In Antigravity `gemini-4-neon` plans, and `gemini-helium` builds and is the light model.

</details>

## Review lenses

A lens is a reviewer agent that asks one question from one angle. Lenses are tools that help you through a stage faster, and they are offers: when the work calls for one, the agent says why in one line, offers it, and logs its own pick, which I can change. The security pair comes with the sensitive route, and is offered once more at Test in Software Delivery on a list match if the route wasn't taken. On a change of about one line that matches nothing sensitive on the list, the agent may judge that no lens is needed, and says so. A skill I typed runs its own lenses without asking again. Each lens starts fresh and never sees its partner's report. They read and report, and none of them builds anything.

<p align="center">
  <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/fig-03-lenses.svg" alt="FIG. 03, lenses advise, I review. Four pairs of review lenses each ask one question, and each pair is offered with a one-line why, at most two pairs a review round; the security pair comes with the sensitive route, and once more at Test in Software Delivery on a list match if the route wasn't taken. Their reports are crossed by a template and posted in the work's record, and I review after." width="800">
</p>

<details>
<summary>Text of FIG. 03</summary>

- **Spec pair, offered on a spec, standard and up.** `executability-lens`: would the spec, built as written, run end to end? `unstated-lens`: what need did nobody write down?
- **QA pair, offered at every build.** `behaviour-lens` runs the change: does it do what was asked? `integrity-lens`: can the tests behind the pass actually fail, and does each one earn its place?
- **Standards pair, offered on a diff, standard and up.** `conventions-lens`: does the diff keep the repo's written rules? `reader-lens`: can the next reader act on what it says?
- **Security pair, with the sensitive route, and once more at Test in Software Delivery on a list match if the route wasn't taken.** `adversarial-lens`: which attack paths does no control stop? `data-lens`: where can the data leak?

Each pair is offered with a one-line why, and the agent picks; a review runs at most two pairs a round, and past that another pair is a trade-off the agent picks on; the security pair, a lens the repo's own rules require and a skill's lenses I typed don't count toward the limit. Each lens runs fresh and alone, and neither lens of a pair sees the other's report. The session crosses the pair by a template; where both lenses hit one spot, it shows first. The reports are posted in the work's record word for word. I review after, and keep or reverse what the agent picked.

</details>

The work file also lists the qualities that matter in my work, each with how it is measured and the lenses that check it; a lens checks the rows it is handed against their measures, and a project may list its own. A Cost limits part says what the work may spend to reach them, such as tests added or follow-up issues; each quality names the costs it answers to, and a cost holds back the lenses of the qualities that name it; a cost no quality names, such as Lens pairs, limits the review itself.

Their reports go into the work's record word for word. The agent sorts the findings and acts on its recommendation for each, and I can reverse any of them. Whether the work is done is my call.

## Who it's for

**It is one person's working configuration, shared as a reference.** Read it, borrow from it, or install it, but adopt it with your own judgement. It is written for my setup (PowerShell on Windows, auto mode, the Concise output style), and a configuration file can change some of it.

**It reaches beyond your machine.** It keeps the work's record where your project keeps it, and posts review reports there word for word, security findings included. This repo keeps its own record in GitHub issues; that is how this repo is run, not part of what the pact installs. Read [Before you install](docs/install.md#before-you-install) and [the threat model](docs/threat-model.md) first.

## What's here

| Path | What it is |
|---|---|
| `pact/rules.md` | The rules: the moves, how much checking, the lenses, the qualities that matter, and when to stop |
| `pact/review.md` | The review procedure a session reads before it runs a lens |
| `pact/posting.md` | The posting procedure a session reads before it posts to the record |
| `pact/tree-check.md` | The tree check a Codex session runs around each lens and `scout` pass |
| `pact/agents/` | The lenses, in pairs, and `scout`, the search helper |
| `pact/commands/` | The pact commands (`/pact:<name>` in Claude Code, `pact-<name>` in skill harnesses): `/pact:scriptorium` is always on, ten defaults (`help`, `scry`, `finis`, `decipher`, `trace`, `banish`, `chronicle`, `inscribe`, `winnow`, `augur`) install unless listed in `commandsOff`, and `/pact:make-it-so` is opt-in via `commands` |
| `pact/hooks/` | The auto-compact hook, installed by default (turn it off with `auto-compact-window` set to `0`): it asks a session to keep a hand-off file and puts it back after compaction. It needs Claude Code 2.1.318 or later |
| `pact/tools/` | The pact tools, off unless you list them: today the poster, which posts free text to GitHub, edits what a session posted, and reads it back, and the cleaner, which removes leftover worktrees and their branches: each removal is a checkpoint |
| `familiars/` | Empty: the agents' contracts are retired |
| `gate/` | The install gate: the pact checks itself before it installs |
| `harnesses/` | What the install knows about each harness: Claude Code, Codex and Antigravity |
| `builder/` | `scriptorium.html`, a page for building a configuration without writing JSON, and its presets; it installs with `/pact:scriptorium` (`pact-scriptorium`) |

The full table, with every agent and where each file installs, is in [docs/reference.md](docs/reference.md).

## Install

The quickest way is the latest release, with Node 24 or later and git. Run it from your home folder, or an empty folder outside every project:

```sh
npx @mephistopheles4/the-pact@latest
```

It asks which configuration you want, clones the newest release, does a dry run, and in a terminal asks once before applying it. On a first install it may stop and give you the same command with `--fetch`, which lets it download the pact's packages: check the registry it names, then run that. [Install from a release](docs/install.md#install-from-a-release) says when it asks and what you trust.

To install from a clone instead, run the install script from the repo root. With no switch it is a dry run: it shows what it would change, and installs nothing until you pass `--apply`.

```sh
node gate/install.mjs
```

The pact's own files go into `~/.pact`, and the rules, agents and commands into `~/.claude`. Where it finds Codex or Antigravity, the install writes their rules and agents, and puts the commands into their skills folders as links, or as copies for Antigravity. While a rule is on, the install also adds the guard's hook to each.

The full how-to, with the command for each shell, is in [docs/install.md](docs/install.md).

## Depends on

- **Claude Code.** The pact is a rules file, agents and settings for it.
- **Node 24 or later,** the current LTS, to install and to run the gate's tests, on Windows, macOS or Linux.
- **git.** The install reads the clone's committed files. On Windows, the gate's tests also use the `sh` that ships with Git for Windows.
- **The models Opus and Haiku,** and Fable for a second opinion when reviewers disagree.
- **[grimoire](https://github.com/mephistopheles4/grimoire).** Its skills are optional.
- **[Matt Pocock's skills](https://github.com/mattpocock/skills),** optional: one of the builder's presets puts them on the workflow's stages.
- **For this repo's own work,** optional: the GitHub CLI (`gh`) for its tracker, and Docker for the Linux test run, with [athanor](https://github.com/mephistopheles4/athanor) 0.2.0 or later to run it through `athanor.json`.
