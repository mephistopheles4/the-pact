# The guard keeps its own shell tokenizer

PACT-292, row 2 of the PACT-288 scan. The scan proposed replacing the guard's hand-written shell tokenizer with `sh-syntax` for bash and `tree-sitter-powershell` for PowerShell. An experiment measured both parsers against real bash and pwsh's own parser, and neither reads the commands the guard must see as well as the guard already does. The scripts, the corpus and the results are attached to PACT-292 as `pact-292-differential.tar.gz`, with a README that says how to run them again.

## Decision

The guard keeps `tokenizeMode` and its helpers in `pact/guard/guard.mts` (lines 130–1264 of `guard.mjs` at 864255b1, about 1,130 lines covering both modes). The wrapper readers (`programAt` and the env, time, timeout and mise scanners) and the assignment evaluators stay ours whichever reader is used, because they hold the guard's own wrapper semantics.

[ADR 0214](0214-packages-are-the-default.md) puts a maintained package before hand-written code, and has new code that a package covers name the requirement no package meets. The tokenizer predates that rule, but this ADR names its requirement the same way: the bar below, which neither parser meets today.

The faults found go upstream as reports the owner files. The question reopens only when a parser passes the bar below.

## What was weighed

- **Adopting `sh-syntax` for bash only.** Not taken. It missed 3 of the 721 guarded calls that bash ran, and the guard missed none:
  - it rejects `>/dev/null export X=1; git push`, which bash runs, and the same for `declare`, `local` and `readonly`;
  - one bad line fails the whole parse, but bash runs every complete line before it;
  - on deep backtick nesting, its recovered tree loses a `gh pr create`.

  It also adds 40 to 50 ms to every hook call. The guard loads in about 5 ms.
- **Adopting both parsers, as the scan proposed.** Not taken. `tree-sitter-powershell` misses 43 commands in PowerShell that pwsh parses without error, such as `/usr/bin/git …`, `-\u` in a parameter and the command after `$env:X = …;`. It also ran past 60 s on one 900 KB input, against the hook's 15 s timeout. A timed-out hook blocks the call in Claude Code and Codex, so this would stop a call the guard now judges, and in Antigravity it lets the call through, so there it would loosen the guard.
- **`tree-sitter-bash`.** Not a candidate. It drops the words after a mid-command redirect and loses commands after some heredocs.
- **pwsh's own parser at runtime.** Out: the guard spawns nothing.

## What it costs

The tokenizer stays ours to maintain until a parser passes.

## How it was measured

- The corpus is every command the guard's tests had it read, logged inside athanor's Linux container: 925 unique commands, each read in both modes. The 7 tests that skip on Linux are not in it.
- The bash oracle was bash 5.2.15 with every builtin but `printf` turned off and `PATH` pointing at an empty folder. A `command_not_found_handle` logged each argv. That handler fires only on a `PATH` lookup, so a call by full path, such as `/usr/bin/git …`, ran unlogged. The run's DEBUG trace shows the 2 such calls, and every reader saw both.
- The PowerShell oracle was pwsh 7.6.11's `Parser.ParseInput`, parse only.
- The parsers tested were sh-syntax 0.8.7, web-tree-sitter 0.27.2, tree-sitter-bash 0.25.1 and tree-sitter-powershell 0.26.6.

## What reopens it

Any parser that feeds what the guard reads, in whole or in part, comes as its own spec on the sensitive route and meets this bar. That includes adopting `sh-syntax` for bash alone. A re-run of the bar decides; an upstream claim that a fault is fixed does not. Every condition must hold:

- **Coverage.** The corpus is the guard's test corpus gathered on all three CI OSes. Today's is Linux only, so a reopen first gathers it in CI's macOS and Windows jobs with the logger in the archive (`instrument.mjs`). On that corpus, the parser misses none of the calls to a program a `GUARD_RULES` row names at the time of the re-run (today: git, gh, pass-cli, op, and node running a pact tool). "Calls" means two things:
  - calls the shells the harnesses run would execute, each shell named with its version, per harness and OS;
  - calls pwsh's AST holds, in PowerShell that pwsh parses without error.

  A program matches as the guard's `programName` reads it after `programAt`. A dynamic word counts as seen only where the guard answers the call as a candidate.
- **Oracles.** They are the archived ones or stronger, and they log calls by full path too. A re-run executes the corpus only inside athanor or another throwaway container, never on the host.
- **Answers.** With the parser swapped in, `answerCall`'s answer is unchanged on the whole corpus: allow, ask or deny, and the row. It holds in each harness and switch setting the guard answers under. At least these:
  - Claude Code with the gh environment;
  - Codex, with and without its app pinned;
  - Antigravity, with and without its rewrite;
  - each switch (`cleaner`, `signet`, `agent-identity`), alone and together.
- **Both modes.** The guard reads every command as bash and as PowerShell and keeps both readings. A parse error in one mode never drops the other mode's reading, and an error is not by itself an allow or a deny. The failed mode is then read by our tokenizer, never as no commands.
- **Time.** On each of CI's three OSes, the whole hook finishes in at most 2 s on these inputs:
  - each of the guard's adversarial 1 MB inputs;
  - each slow input of the parser, counting the archived ones and every input in a timeout or hang report on its tracker.

  It also adds at most 10 ms per call at the median over the ordinary corpus, load included.
- **Limits.** The parser fails closed on its own limits: stack depth, nesting, size and time. A parse past its budget denies. A limit is not a parse error.
- **Install.** The parser loads from `pact/deps` in CI's three jobs and in an installed pact, under every harness in `harnesses/known.json`.
- **Supply chain.** Adoption updates the threat model's "Code that runs" entry. The parser goes in `pact/deps` as ADR 0214 sets: an exact version, locked by its `package-lock.json`, installed with `--ignore-scripts` and audited in CI. It also meets the age rule `gates/` applies to its checks' packages. Each version bump gets the security pair.

Today's results against Coverage:

| Reader | Calls bash ran (721) | Against pwsh's AST |
| --- | --- | --- |
| The guard | 0 missed | 0 missed; 672 of 902 commands match it exactly |
| sh-syntax | 3 missed; it also rejects 36 inputs | not a PowerShell reader |
| tree-sitter-powershell | not a bash reader | 43 missed; one parse runs past 60 s |

## How this was decided

- **2026-12-23.** PACT-356: a timed-out hook blocks the call in Claude Code and Codex. Only the reason about the timeout changed; the decision stands.
- **2026-12-24.** PACT-409: the age rule is the one `gates/` applies to its checks' packages.
