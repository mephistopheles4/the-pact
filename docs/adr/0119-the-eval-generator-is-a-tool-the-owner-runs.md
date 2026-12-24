# The eval generator is a tool the owner runs

`evals/gen.mts` writes each case in `evals/cases/` twice, with the pact's rules text as the appended system prompt and without, and prints the `claude plugin eval` commands for the owner to type (#405). It runs nothing, and nothing runs an eval: no CI job, hook or gate check. The gate's tests run the generator and `check` only, with no `claude` call.

A round is evidence the owner weighs, never a gate ([ADR 0136](0136-an-eval-round-is-evidence-the-owner-weighs.md)), and never a probe ([ADR 0045](0045-agent-and-rule-changes-are-proved-by-review-not-by-probe.md)). How to run one is in [the evals' README](../../evals/README.md).

## Why cases came back

ADR 0045 deleted the lenses' practice cases because each run cost a session the owner started by hand, and the runs mostly tested themselves. These cases come on other terms:

- **Run only on the owner's ask.** A cost paid on every change is what ended the practice cases.
- **Cheap and headless.** Haiku, one run per arm, `--max-cost-usd 1` per run. The first whole round cost about $0.10.
- **Aimed at cutting text.** A case asks whether Claude follows a rule without the rule's text. A pass without it makes the text a candidate to cut, for the owner to decide.

## The front matter

`claude plugin eval` ends a case's front matter at the first `---` it meets, anywhere in the text, and the rules text holds one in its first table. The first try (#402) wrote the rules as a block scalar first in the front matter, so every with-rules run lost the case's own keys, and most of the rules went into the user prompt. The generator writes the case's keys, then the rules as one JSON string with every hyphen escaped, and reads each with-rules copy back the way the eval does before it writes anything. A gate test builds the broken layout and is seen to fail on it.

`check` reads a first run's JSON before the rest are spent. A run passes only when each case kept its own `max_turns`, its prompt holds only the case text, and every run took one turn.

## Limits

- **No case grants a tool.** Every printed run also denies the read, write, shell, web and subagent tools, so no run reaches a real repository, network or credential, whatever the eval makes of an empty tool list. A tool call would show as a second turn, which `check` fails.
- **`--no-publish` on every printed run.** The report stays on the owner's machine.
- **`--trust-plugin` on every printed run.** It trusts only the folder the generator just wrote. With `--json` the eval can't stop to ask, and it refuses an untrusted folder.
- **Checked against Claude Code 2.1.310.** The flags, the front-matter reading and the JSON fields are its interfaces. After an update, generate with `--canary` and run the printed steps 1 and 2 before trusting a round.
- **The default render runs the gate's render core in-process.** It keeps the two-part verdict ([ADR 0032](0032-gate-modules-split-into-a-core-and-a-thin-wrapper.md)) and prints no error text. It doesn't hold to committed code, refuse `NODE_OPTIONS` or set a time limit: no install verdict rests on this render, which only feeds eval text the owner reads by hand.
- **The judge is not trusted alone.** Every reply is read by hand; the Haiku judge was wrong in both earlier rounds.

## What was weighed

- **The tool starting the eval itself,** with the limits enforced in code. Not taken: every paid run stays a command the owner types, and the tool stays testable with no `claude` call.
- **The owner's installed rules as the default.** Not taken: the default render is reproducible and holds no private configuration. `--rules` takes the installed copy.
- **A case with a shell.** Split off to #415: it needs a scaffold that runs bash as the owner, and paid runs to check.
- **Cases with read tools.** Not taken: the workspace is empty, so the tools add nothing but reach.

## How this was decided

- **2026-10-25.** Decided on #405, spec revision 4, standard tier. Its questions were answered by the lead under the owner's standing instruction for the day, not by the owner in chat. The lead declined the security pair on the spec and at Test, and the owner confirmed that in the lead's chat: no attacker is in scope, since the only input is the owner's own command line.
- **2026-11-03.** A round, first no evidence for a rule change, became evidence the owner weighs ([ADR 0136](0136-an-eval-round-is-evidence-the-owner-weighs.md)).
- **2026-12-23.** PACT-405 rewrote the page to say what holds.
