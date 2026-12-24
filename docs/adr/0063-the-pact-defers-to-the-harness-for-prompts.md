# The pact defers to the harness for prompts

The pact leaves it to the harness to ask before a risky step. Its settings overlay sets no ask rule, and the install takes out the ones an older pact set. It adds an ask rule only where a decision of its own calls for one. There are three today.

## What it covers

- **The overlay** (`pact/settings.overlay.json`) sets auto mode, the usage line and the pact's hooks. It holds no `permissions.ask`, and seam A, the install's check of the files it stages, refuses one as `settings-unlisted`. That check also refuses the banned keys, and any mode but `auto`.
- **The three ask rules the install adds,** each recorded, so that only a rule the install added is taken out again:
  - two on `cleaner.mjs remove --override`, for Bash and PowerShell, while the cleaner is on ([ADR 0151](0151-the-cleaner-overrides-a-soft-risk-only-on-the-owners-tag.md));
  - one on typing into your own terminal, while Claude Code is in the install ([ADR 0194](0194-the-install-asks-before-an-agent-types-into-your-terminal.md)).
- **The 56 retired rules** (`RETIRED_ASK`): 52 that the overlay once set, on the install's apply, its review folder, its record, rulesets and branch protection, and edits under `~/.claude/`; and four broad installer rules that an even older pact left in live files: `PowerShell(*install.mjs*)`, `PowerShell(*install-run.mjs*)`, `Bash(*nstall.mjs*)` and `Bash(*nstall-run.mjs*)`. The install drops each from the live ask list, matched exactly and case-sensitively. A rule of the owner's own that only looks like one stays. The dry run names each removal and gives the count, and the check after an apply sees that none is left.

## What stands where a rule stood

- **Edits under `~/.claude/` and to `~/.claude.json`:** Claude Code's protected paths. In auto mode an edit there goes to its classifier.
- **The install's apply:** auto mode's classifier, and `AGENTS.md`, "Installing the pact", which says when an install waits for the owner. Nothing prompts, and a lead's start prompt can clear a soft block.
- **`gh` commands on rulesets or branch protection:** only the classifier's own soft blocks.
- **A dry run with `--review-folder`:** its own folder checks, which refuse the Claude home and any `.claude` folder. It writes the owner's block text with no prompt.

The threat model accepts what gets past these under [The pact gets loosened](../threat-model.md#accepted-threat-classes).

## Why

- **The owner asked for it.** "I don't even need the prompts anymore", and, on keeping a few edit asks, "We are trying to do what the harness already does again" (#265, from chat on 2026-10-11).
- **The rules misfired on mentions.** A `gh` command whose body said "ruleset" prompted the owner. The pact's own tests carried a model of Claude Code's matcher, the cost of a guard that matches text.
- **The pact states only what the harness can't.** Claude Code guards its own configuration, and auto mode's classifier weighs edits that loosen permissions or rewrite instructions.

## What matching command text can't do

This holds for any ask or deny rule on a command's text. It was first written for the guard on the old installer.

- **An ask rule is a prompt, not a boundary.** It matches the command text a session writes, and Claude Code's permissions page says it "isn't a security boundary around the program".
- **No set of rules catches a string built at run time,** or a program named without its usual file name. A rule added for those would claim a strength it can't have.
- **Such a rule answers a misread go-ahead,** not a session set on getting past it: that session could copy the files by hand.
- **It fires on a mention too,** prose included, so a post that names a guarded command goes through a file, never inline. A prompt on every diff, search and dry run also trains the owner to approve without reading.
- **A typed en dash looks like a hyphen,** in review and in a console, and PowerShell takes a hyphen, U+2013, U+2014 and U+2015 alike as a parameter's dash. So the dry run prints a rule's backslash, and any character outside printable ASCII, as `\u` and four hex digits.

## Not chosen

- **An auto-mode block rule (`autoMode.soft_deny`)** for the apply and for protection changes. It matches by meaning, but brings back a pact-made guard, needs seam A to admit a new key and the merge to union a new list, and a start prompt can still clear it. The owner chose not now.
- **A refusal of a review folder inside a git working tree.** It stops one careless path only, since the source blocks are readable anyway. The owner chose not now.
- **Having the install remove the old PowerShell installer's rules.** It takes out only exact strings it holds. The owner removes these by search text, as the next section says.

## Rules the owner removes by hand

Older pacts also added ask rules that guarded `install.ps1`, the PowerShell installer the pact used before the Node one. The install doesn't know them, so they stay in a live `settings.json` until the owner takes them out.

- **The search text is `nstall.ps1`,** with no leading `i`: the Bash rules leave it out, so that a capitalised name still matches. The owner deletes every line in `permissions.ask` that holds it, and any comma that leaves before `]`. [The install guide](../install.md) gives the steps and the two checks after them, and names two review rules to delete as well.
- **A search text, not a list of lines,** because six of the rules hold dash characters that look like hyphens on screen. It also catches two older spellings of a rule.
- **No session reads or edits the live file,** which can hold API keys.

## The accepted risk: a rollback to the old installer

No rule asks before an older commit's `install.ps1` runs. A fooled session, such as one steered by text it read, can check out a commit from before the Node installer from history, in any clone, and run that installer with its apply switch. It replaces the live rules file and agents with an older pact, which lacks later defences, and later sessions run under it until the owner reinstalls.

- **On Linux and macOS** the old installer also widens `settings.json`'s mode, so other local users can read any key in it.
- **Why it is accepted.** The rules matched only a command from an old checkout, and a session's shell can write the Claude home folder without them, so they added little. The owner accepted the risk on 2026-10-10 (mephistopheles4/the-pact#217).
- **What is left:** the checks before a rollback ([ADR 0059](0059-the-pact-keeps-no-rollback-path-to-install-ps1.md)), which are text a session reads and not a control, and Claude Code's own auto-mode checks, which aren't documented to stop this.
- **How it would show.** Only afterwards: the old installer doesn't update `~/.pact/install.json`, so the next dry run lists the replaced rules file under `Drift:`, as changed since the install.

## How this was decided

- **2026-10-11** in mephistopheles4/the-pact#265: the owner decided to drop the ask rules. On spec revision 2 the owner chose proceed, no block rule and no review-folder refusal. The security pair read the spec and the diff.
- **2026-12-23.** PACT-402: the four broad rules, the by-hand removal and the rollback risk moved here from ADRs 0042, 0049 and 0052, which are deleted.
- **2026-12-23.** PACT-406 rewrote the page to say what holds. The title used to say the pact sets no ask rules, which ADRs 0151 and 0194 had changed. The file is renamed to match.
