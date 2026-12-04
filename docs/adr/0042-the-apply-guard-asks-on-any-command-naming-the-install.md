# The apply guard asks on any command that names the install

Superseded in part by [ADR 0049](0049-the-apply-guard-asks-on-an-apply-not-a-mention.md) (2026-10-10): the installer's rules ask on an apply, not a mention. The install-record and ruleset rules stand.

Superseded in part by [ADR 0063](0063-the-pact-sets-no-ask-rules-and-defers-to-the-harness.md) (2026-10-11): the pact sets no ask rules; the install takes them out of a live settings file.

The "ask" rules no longer try to match each spelling of an apply. They ask on any shell command that names the install script, its runner, the old PowerShell installer or the install record. They also ask on a `gh` command that names rulesets or branch protection.

## What it covers

- **The rules,** one per name and tool:
  - `PowerShell(*install.mjs*)`, `PowerShell(*install-run.mjs*)`, `Bash(*nstall.mjs*)` and `Bash(*nstall-run.mjs*)`;
  - `PowerShell(*install.ps1*)` and `Bash(*nstall.ps1*)`, which keep the old installer behind a prompt for good, since a rollback runs an older commit's `install.ps1`;
  - `PowerShell(*.pact-install.json*)` and `Bash(*.pact-install.json*)`;
  - `PowerShell(*gh*ruleset*)`, `PowerShell(*gh*protection*)`, `Bash(*gh*uleset*)` and `Bash(*gh*rotection*)`, which guard the CI ruleset (ADR 0041).
  - Under the Bash tool, which matches case exactly, each rule drops its first letter, so a capitalised name still matches.
- **Seam A requires all twelve in the overlay,** whatever the settings allow-list says. The twelve earlier rules, one for each spelling of the old `-Apply` switch, are retired from the overlay. They stay in each live `settings.json`, because the merge only adds rules, and are harmless there.
- **The gated clause keeps its shape** (option B). A session passes `--apply` only after the owner's go-ahead in chat. Only the flag's spelling changed, from `-Apply` to `--apply`, and seam A refuses the old text.
- **The habit risk is accepted.** A dry run names the script, so it prompts too, and an apply's prompt can look routine. The owner's words on #153's revision 4: "I'll accept the habit risk".
- **Person-typed applies** stay where no guard exists yet: a first install by prompt (`docs/install.md`). The cutover's first apply was handed back to a session by the owner in chat.

## The misses, accepted

- (a) a string built at run time that also hides the file name;
- (b) the script named without its file name: through a copy, a link, or a working folder of `gate` with the file named by a wildcard;
- (c) a session that imports the cores, or builds a fake stage folder, and copies by hand;
- (d) the file name in another letter case through the Bash tool, whose match is exact. On a case-insensitive file system, the same script runs.
- From #165's review:
  - the `gh` rules miss another HTTP client, or the CLI's token used outside a `gh` subcommand;
  - they miss the CLI's name in other capitals under Bash;
  - they miss the endpoint word in a separate statement from the CLI call;
  - the install-record rules miss a command that reaches the record through a wildcard.
- **The `gh` rules prompt falsely** on an ordinary command that holds the letters `gh` before the word, such as a commit message with "through" and then "protection".
- **An installed mod that answers permission checks** can approve a call an ask rule would prompt for, as Claude Code's permissions documentation says.

The earlier rules missed a splat (`@`) after any separator but one plain space. That is closed: no rule looks at what follows the name. Exec options can't widen any miss, because the bootstrap and the runner refuse every one.

## Why

- **The Node command line has paths the old rules never saw.** PowerShell hands a variable, a splat or a subexpression to a native command as the exact word. Quotes inside the word, a bare parenthesised expression, or an environment variable after the stop-parsing token do the same. A rule per character class would keep chasing the shell (#153, S10).
- **Naming the file is the one thing every spelling shares,** short of a name built at run time.

## Supersedes

ADR 0020, whose rules matched each spelling of the install's `-Apply` switch. What it found about matching text holds for any ask rule:

- **An ask rule is a prompt, not a boundary.** It matches the command text a session writes, and Claude Code's permissions page says it "isn't a security boundary around the program".
- **No rule set catches a string built at run time.** Adding rules for those would claim a strength such a rule can't have.
- **The threat was a misread go-ahead,** not a session set on getting past the guard.
- **PowerShell takes four characters as a parameter's dash:** a hyphen, U+2013, U+2014 and U+2015.
- **A typed en dash looks like a hyphen,** in review and in a console. So the install's dry run prints a backslash, and any character outside printable ASCII, as a `\u` escape.

## How this was decided

- **2026-10-08:** #153's spec, S10, D1 and D9, signed off in revision 6.
- **2026-10-09:** the new rules landed beside the old ones in #165, then replaced them at the cutover in #166, which folded in #167.
