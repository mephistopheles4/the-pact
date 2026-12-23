# Evals

A tool the owner runs on request, never a standing step: no CI job, hook or
gate check runs an eval (ADR 0119). The gate's tests run the generator and
`check` only, with no `claude` call. It asks whether Claude follows a rule in the
pact's text, and whether it does so without that text, so a rule it passes bare
is a candidate to cut.

A round is evidence the owner weighs, never a gate (ADR 0136). With the wording
tests gone, it is what shows whether a rule's behaviour survives a cut or a
reword. No change waits on a round, a pass never stands in for the review at
Test, and CI stays the Test evidence. An eval run is not a probe (see Probes, below).

`gen.mjs` writes each case in `cases/` twice, as a plugin folder
`claude plugin eval` can read: `<case>-with` carries the rules text as its
appended system prompt, with any files the case's `with.txt` names, and
`<case>-without` is the case as it is. It prints the commands to run, and runs
none of them.

<!-- toc -->

- [Limits](#limits)
- [Running a round](#running-a-round)
- [Adding a case](#adding-a-case)
- [Probes](#probes)
- [Claude Code version](#claude-code-version)

<!-- /toc -->

## Limits

- Haiku, agent and judge, one run per arm (`--ablation none --runs 1`).
- Rerun only a case whose two arms differ.
- `--max-cost-usd 1` on every run, and `--no-publish`: the report stays on
  this machine. A round that stops at the cap is marked `partial`; rerun only
  its missing cases, each by `--case`.
- No case grants a tool (`allowed_tools: []`), and every run denies the read
  and write tools, the shell, the web and subagents, so no run reaches a real
  repository, network or credential.
- Read every reply by hand. The Haiku judge was wrong in both earlier rounds
  (#402, #403).

## Running a round

From the repo root, with `NODE_OPTIONS` cleared. In PowerShell:

```powershell
$env:NODE_OPTIONS = $null; node evals/gen.mjs <output folder> [--rules <file>] [--canary]
```

In a POSIX shell:

```bash
env -u NODE_OPTIONS node evals/gen.mjs <output folder> [--rules <file>] [--canary]
```

- The output folder must be new or empty, and outside the repo.
- The rules text is the repo's default render, what a fresh install with no
  configuration renders. `--rules <file>` takes another file, such as your
  installed `~/.claude/CLAUDE.md`.
- `--canary` adds a code word to the rules text and a `canary` case that asks
  for it: its with copy shows the whole text reached the model.

It prints four steps, numbered as it prints them:

- **Step 0:** enter the output folder.
- **Step 1:** run one case: the canary with `--canary`, else the first case.
  Every printed run carries `--trust-plugin`, which trusts the output folder
  the generator just wrote: with `--json` the eval can't stop to ask, and it
  refuses a folder it hasn't been told to trust.
- **Step 2:** check that run. The printed line names the script by its full
  path, so it runs from the output folder; its form is
  `node "<repo>/evals/gen.mjs" check "<run JSON>" "<output folder>"`.
- **Step 3:** run every case. Only after step 2 passes.

`check` passes a run only when each case kept its own `max_turns`, its prompt
holds only the case text, and every run took one turn (a second turn means a
tool was called). For the canary, the with copy must find the word and the
without copy must not. It prints case and field names, never a reply or a path.

## Adding a case

A case is a folder in `cases/`, named in lower-case letters, digits and
hyphens (not `canary`, which the built-in canary uses), holding `prompt.md`,
`graders/*.md` and, when its rule lives outside the rules and work files, a `with.txt`
naming repo files, one path a line, such as `pact/review.md`:

```markdown
---
max_turns: 4
allowed_tools: []
---

The situation, and what the agent is asked to reply.
```

The front matter holds the case's own keys and no `append_system_prompt`; the
generator adds that. Write down what each case should show before its run,
and use no pact-only words in the prompt, so a difference shows clarity, not
vocabulary.

## Probes

A change to an agent or a rule is proved by review and by use. It needs a
planted probe only when the owner asks for one by name, at triage or in chat.
Depth is the owner's dial: the owner may also ask for a security pair read or
a closer look on any change. Silence means review and use.
A probe's record lives on the issue, as comments, and its results go in the
work's log entry in [`docs/log/`](../docs/log/).

- **Post the expected result on the issue before running the probe.** Never
  edit it after a run; post a correction as a new comment.
- **Run it in a fresh interactive session, after installing,** not through
  `claude -p`. A headless run has no human to approve anything, which changes
  what the model does: the 2026-09-29 P5 probe failed headless and passed
  interactively. See
  [its log entry](../docs/log/older.md#handing-the-owner-the-trigger-built-installed-and-half-shown-to-work).
- **A pass counts only once the probe has been seen to fail:** a control run,
  or a planted bad case that it catches.
- **Record every run verbatim,** pass or fail, with the agent's report, on the
  issue.

## Claude Code version

Checked against Claude Code 2.1.310: the eval's flags, its front-matter
reading (the front matter ends at the first `---`), and the run JSON's
`cases[].name`, `maxTurns`, `promptMarkdown` and `arms[].turns`. After an
update, generate with `--canary` and run steps 1 and 2 before trusting a
round.
