# Spec: project setup, its one offer, and the guard audit

Status: approved to build (Standard tier, `PACT-162`), in four pull requests
(S8). Counts once on `main`.

- **Intent:** a person can set a project up in a few minutes with short files
  that say who it protects against and what matters. They hear about that once
  per project at most. They can then ask which guards stop nobody, and new
  guards stop being added without an attacker.
- **Business driver:** less weight; the owner's "we overdo our security".
- **Trade-offs:** maintainability over reliability for the offer (S3), and a
  smaller set of guards over defence in depth (S6).

<!-- toc -->

- [S1 Names and shape](#s1-names-and-shape)
- [S2 `/pact:inscribe`](#s2-pactinscribe)
- [S3 The offer, once](#s3-the-offer-once)
- [S4 `/pact:help`](#s4-pacthelp)
- [S5 `/pact:winnow [path]`](#s5-pactwinnow-path)
- [S6 The rule for new work](#s6-the-rule-for-new-work)
- [S7 A project's own sensitive work](#s7-a-projects-own-sensitive-work)
- [S8 Order](#s8-order)
- [S9 Acceptance claims](#s9-acceptance-claims)
- [S10 Needs a human, and rollback](#s10-needs-a-human-and-rollback)
- [Left out](#left-out)

<!-- /toc -->

## S1 Names and shape

| Command | What its `description` says |
| --- | --- |
| `/pact:inscribe` (`pact-inscribe`) | Project setup: asks a few questions and writes the project's key files, such as its threat model |
| `/pact:winnow` (`pact-winnow`) | Security audit: lists the project's guards and which of them stop no attacker, and changes nothing |

- **Found by plain words.** Typing `/setup` should list inscribe, and `/audit`
  should list winnow. Claude Code's `/` menu also matches a query against the
  start of a word in a command's description, so the descriptions hold the
  single words "setup" and "audit". The rest of the wording may change. A
  description holds no colon followed by a space, which YAML would misread.
- Codex (0.173.0) and Antigravity (1.5.24) match names only, so `setup` finds
  nothing there. Nothing is added for them: the offer, `/pact:help` and the
  first-install line name the command.
- Both are prompt files in `pact/commands/` with
  `disable-model-invocation: true`, typed by the person only, on by default,
  and can be turned off in `commandsOff`. No new script or tool.
- The audit is a command, not a lens. A lens reads one change; this reads a
  whole project, on demand. The rule in S6 covers new work.

## S2 `/pact:inscribe`

1. **Look first.** It reads the project's instructions, README, docs and build
   files, and finds which of the six items below are already there, in whatever
   place the project keeps them.
2. **Ask.** One plain question per missing item, each with a suggested answer
   drawn from what it read. Each can be skipped, and "skip the rest" ends the
   questions.
3. **Show, then write.** It shows the full text of each new file and the exact
   change to each file that exists, and writes after one yes. It never rewords
   or removes what the person wrote. It commits nothing.
4. **Say what was made.** One line per file: what it is for and who reads it.

| Item | Where it goes when the project has no place for it | Who reads it |
| --- | --- | --- |
| What matters most | "Business drivers" in the instructions file | Every session, to settle trade-offs |
| Threat model | `docs/threat-model.md`, linked from the instructions file | The security lenses, `/pact:winnow`, the rule in S6 |
| The project's words | `CONTEXT.md`, linked from the instructions file | Every session, for names |
| Where work is recorded | "Where work is recorded" in the instructions file | Every session |
| How to run the checks | "Checks" in the instructions file, one line | Every session |
| What else is sensitive here | "Sensitive work" in the instructions file | The tier proposal (S7) |

- **The instructions file** is the project's `AGENTS.md`, or its `CLAUDE.md`
  when that is the only one. With neither, it writes `AGENTS.md`. Claude Code
  loads only `CLAUDE.md`, so when it writes to `AGENTS.md` and no `CLAUDE.md`
  loads it, it adds the line `@AGENTS.md` there, making the file if needed.
- **There, but not where sessions look.** A threat model or word list with no
  link, or drivers or sensitive labels not under the table's heading, gets just
  the link or the heading, with no question.
- **Short.** Limits for a new project: 20 lines added to the instructions file,
  40 for the threat model, 10 terms in `CONTEXT.md`. A skipped item leaves no
  empty heading.
- **The threat model's parts,** in the order `review.md` reads them:
  **Boundaries** (what comes in from outside, what goes out, and what already
  holds each); **Who we protect against** (each attacker by name, what they can
  reach, what they want); **Out of scope**; **Accepted**. It writes only what
  the person agreed to, and an accepted risk only in their words.
- **Run again** in a project that is set up, it offers only what is missing.
- This repo's `CONTEXT.md` says an accepted threat class never lives in a file
  the pact installs, since `/pact:inscribe` may create a threat model.

## S3 The offer, once

**The rules text shows it, not a hook.** One paragraph in `pact/rules.md`, in
this sense:

> **Offer setup once.** This is for a session I started myself, in a git
> repository with no threat model and no "Business drivers" in its
> instructions. Read `~/.pact/projects.txt`. If no line there names this
> repository, add `offered <repository>`, then tell me in one line what
> `/pact:inscribe` does. If the line can't be added without asking me for
> permission, say nothing. Don't wait for an answer. If I say no, add
> `never <repository>`.

| | Rules text (chosen) | Session-start hook |
| --- | --- | --- |
| Cost | One paragraph, the same in all three apps | A script, new install code for three hook formats, a program at every session start, and one more hook to trust in Codex |
| Can it repeat? | Only if a session skips the write, or two start at the same moment. The line is written before the offer is shown | No |
| Can it be missed? | Yes, by a forgetful session, or in an app that can't write outside the project | Rarely |

A missed offer costs little: the install's closing line and `/pact:help` say the
same thing. If it does repeat in use, the hook is the next step, with the same
file.

**The file.** `~/.pact/projects.txt`, plain text, one line per event,
`<done|offered|never> <repository>`. Lines are only added, and the last one for
a repository wins. All three states silence the offer. The file is made at the
first write.

- **The repository** is the `origin` address as `host/owner/name`, lower case,
  without `.git`, so the SSH and HTTPS forms, worktrees and second clones are
  one project. With no `origin`, it is the path of the shared git folder
  (`git rev-parse --path-format=absolute --git-common-dir`). With no git, there
  is no offer. The paragraph, or the command file it points to, says this rule,
  so each session writes the same name.
- `/pact:inscribe` adds `done` when it ends, even if every question was skipped.
- A project with a threat model or Business drivers needs no line and gets no
  offer. A threat model is a Markdown file whose name holds "threat model" in
  any spelling (`threat-model.md`, `THREAT-MODEL.md`), or one the instructions
  link to.
- The install never writes, reads or deletes this file, and nothing in it is
  posted.

**Off.** `"setup-offer": false` in `settings` in `~/.pact/config.json` takes the
paragraph out of the rules. It is on by default, also for a saved configuration
without the key, and Scriptorium's Settings shows the switch. A project's
configuration can't set it. With `inscribe` in `commandsOff`, the paragraph goes
too. The cloud copy never carries it, since a cloud session forgets the file and
has no commands.

**First install.** When there was no earlier install record, the apply prints
one line before its result line: "New here? Run /pact:inscribe in a project to
set it up (pact-inscribe in Codex and Antigravity)." It prints nothing with the
offer or the command off.

## S4 `/pact:help`

- A new section, **This project**: the six items, each "here" with its path or
  "missing", then how to run setup. It checks only that files and headings
  exist, and writes nothing. Outside a git repository it says so in one line.
- Its command list gains both commands, each with its plain word: "inscribe
  (setup)", "winnow (audit)".

## S5 `/pact:winnow [path]`

1. **No threat model, no audit.** It says so in one line, names
   `/pact:inscribe`, and stops. It never invents attackers.
2. **List the guards,** in the whole project or under the path. A guard is code,
   a setting, a test or a written rule whose purpose is to stop someone hostile.
3. **Ask two things of each.** Which named attacker in the threat model does it
   stop? Does that attacker have another road to the same thing, left open
   anyway?
4. **Sort into three lists.**

| List | Holds |
| --- | --- |
| **Cut?** numbered | Guards that stop no in-scope attacker, or whose attacker has another open road. Each says where it is, why, and what goes with it (tests, docs) |
| **Keep** | Guards with an attacker and no other road, or named in the threat model as what holds a boundary. One line each |
| **Catches mistakes** | Checks that stop an honest error, not an attacker. Listed apart, never proposed for cutting |

   - One it can't place goes under **Cut?** marked "unsure", with the question
     that would settle it. One on the sensitive list says which label.
   - An open road that matters is said first, above the lists: the answer may be
     to close it, not to cut the guard.
   - An older threat model with no list of named attackers still works: its
     boundaries and in-scope lines stand in for them.
5. **Change nothing.** It edits, files and posts nothing; the lists stay in
   chat, since they describe weak spots. The person answers by number, and each
   cut is then ordinary work, with its own pull request and review.

It uses the project's own words from `CONTEXT.md` when there is one.

## S6 The rule for new work

In Cost limits, beside "The security bar":

> **A guard names its attacker.** Add a guard only against an attacker the
> project's threat model places in scope, and say which. With no threat model,
> add one only for work on the sensitive-work list. Any other is left out and
> noted, unless I ask for it.

- **It sits outside the replaceable tables** on purpose. The Hardening row
  already says nearly this, but a saved copy of that table freezes it.
- **The Hardening row** becomes "Guards the rule 'A guard names its attacker'
  leaves out", so the test is written once. This also fixes
  `builder/default-config/blocks/cost-limits.md`, whose older wording points to
  a definition that no longer exists. The sources are `pact/rules.md`,
  `builder/parts.mjs` and the six files in `builder/presets/`. A person's own
  saved table changes only when they save from Scriptorium; the rule reaches
  them either way.
- **What changes in effect:** with a threat model, work on the sensitive list no
  longer gets a guard just for being on the list. The lenses still report there,
  and the fix is still the person's call. `review.md`'s Threat model section
  sorts findings, not new guards, and stays as it is.

## S7 A project's own sensitive work

One sentence after the sensitive part, outside its marks: "Labels under
'Sensitive work' in a project's instructions are added to the sensitive-work
list for that project." It only adds. Taking a label away stays in the person's own configuration, since a
cloned project's file should not switch a check off. `AGENTS.md`'s full text of
the sensitive-work default says the same.

## S8 Order

| PR | Holds | Needs |
| --- | --- | --- |
| 1 | `/pact:inscribe` and its line in `/pact:help`, S7, this file | `PACT-155` |
| 2 | The offer, its switch and the first-install line | 1 |
| 3 | `/pact:help`'s section | 1 |
| 4 | `/pact:winnow`, its line in `/pact:help`, and S6 with the Hardening fix | 1 |

PRs 3 and 4 don't depend on 2. Both 3 and 4 edit `pact/commands/help.md`, so the
later one rebases.

## S9 Acceptance claims

- **C1.** In a repository with only a README, `/pact:inscribe` with two answers
  and the rest skipped writes only those two items, within the limits, after
  showing them. Run in a project with its own `CLAUDE.md` and a threat model
  elsewhere, it leaves every existing line as it was and links to that threat
  model.
- **C2.** In a repository with neither key item, the first session gives the
  offer in one line and `projects.txt` gains one `offered` line. A second
  session, one in a new worktree, and one in a clone with the other address form
  give none.
- **C3.** No offer appears in a project with a threat model, after `never`, or
  in a subagent.
- **C4.** With `setup-offer` false, or `inscribe` in `commandsOff`, the rendered
  rules for all three apps hold no offer paragraph. The cloud copy never does.
- **C5.** The apply prints the first-install line once, before its result line,
  with no earlier record, and not on the next install.
- **C6.** `/pact:help` names each of the six items as here or missing, in one
  project with some of them and one with none.
- **C7.** `/pact:winnow` on a small sample project with a threat model puts a
  guard with no attacker, a guard with an open second road, a needed guard and a
  mistake check in their right lists, and changes no file. With no threat model
  it stops with the one line.
- **C8.** The rendered rules hold "A guard names its attacker" for a
  configuration that replaces the `cost-limits` table.
- **C9.** CI's three jobs pass on each reviewed head.
- **C10.** In Claude Code's `/` menu, typing `/setup` lists `/pact:inscribe` and
  typing `/audit` lists `/pact:winnow`. Each description holds its word as a
  single word. What Codex and Antigravity show for the same words is recorded.

C4, C5, C8, the two words in C10 and the command lists get gate tests. C1, C2,
C3, C6, C7 and the menus in C10 are recorded runs: each once in Claude Code, and
C2 and C10 also once in Codex and once in Antigravity. No other tests are added.

## S10 Needs a human, and rollback

- Each merge, and each install's apply.
- Rollback: revert the PR. `projects.txt` and the files `/pact:inscribe` wrote
  stay, and are the person's. An older pact refuses the `setup-offer` key and
  the new names in `commandsOff`, so `docs/install.md`'s rollback section says
  to take them out first.

## Left out

- A schedule or reminder for the audit.
- Rewriting an existing threat model into the new shape.
- A shared or per-team record of who declined.
