# The guard keeps its own shell tokenizer

PACT-292, row 2 of the PACT-288 scan. The scan proposed replacing the guard's hand-written shell tokenizer with `sh-syntax` for bash and `tree-sitter-powershell` for PowerShell. An experiment measured both parsers against real bash and pwsh's own parser, and neither reads the commands the guard must see as well as the guard already does. The scripts, the corpus and the results are attached to PACT-292 as `pact-292-differential.tar.gz`, with a README that says how to run them again.

## Decision

The guard keeps `tokenizeMode` and its helpers in `pact/guard/guard.mjs` (lines 130–1264 at 864255b1, about 1,130 lines covering both modes). The wrapper readers (`programAt` and the env, time, timeout and mise scanners) and the assignment evaluators stay ours whichever reader is used, because they hold the guard's own wrapper semantics.

The faults found go upstream as reports the owner files. The question reopens only when a parser passes the bar below.

## What was weighed

- **Adopt `sh-syntax` for bash only.** Not taken. It missed 3 of the 721 guarded calls that bash ran, and the guard missed none:
  - it rejects `>/dev/null export X=1; git push`, which bash runs, and the same for `declare`, `local` and `readonly`;
  - one bad line fails the whole parse, but bash runs every complete line before it;
  - on deep backtick nesting, its recovered tree loses a `gh pr create`.

  It also adds 40 to 50 ms to every hook call. The guard loads in about 5 ms.
- **Adopt both parsers, as the scan proposed.** Not taken. `tree-sitter-powershell` misses 43 commands in PowerShell that pwsh parses without error, such as `/usr/bin/git …`, `-\u` in a parameter and the command after `$env:X = …;`. It also ran past 60 s on one 900 KB input, against the hook's 15 s timeout. A timed-out hook lets the call through, so this would loosen the guard.
- **`tree-sitter-bash`.** Not a candidate. It drops the words after a mid-command redirect and loses commands after some heredocs.
- **pwsh's own parser at runtime.** Out: the guard spawns nothing.

## What it costs

- The tokenizer stays ours to maintain until a parser passes.
- Today's numbers come from a corpus gathered on Linux: the guard's tests, logged inside athanor. The 7 tests that skip on Linux are not in it.
- The oracles were these two:
  - bash 5.2.15, with every builtin but `printf` turned off, `PATH` pointing at an empty folder, and a `command_not_found_handle` that logs each argv;
  - pwsh 7.6.11's `Parser.ParseInput`, parse only.
- The parser versions tested were sh-syntax 0.8.7, web-tree-sitter 0.27.2, tree-sitter-bash 0.25.1 and tree-sitter-powershell 0.26.6.

## What reopens it

A parser replaces the tokenizer only when a re-run of this bar passes. An upstream claim that a fault is fixed does not reopen it. Every condition must hold:

- **Coverage.** The corpus is the guard's test corpus gathered on all three CI OSes. Today's corpus is Linux only, so a reopen first gathers it in CI's macOS and Windows jobs with the archived logger. On that corpus, the parser misses none of the calls to a program a guard row names: git, gh, pass-cli, op, and node running a pact tool. "Calls" means two things:
  - calls the shells the harnesses run would execute, each shell named with its version, per harness and OS;
  - calls pwsh's AST holds, in PowerShell that pwsh parses without error.

  A program matches by its basename after `programAt`. A dynamic word counts as seen only where the guard answers the call as a candidate.
- **Answers.** With the parser swapped in, `answerCall`'s answer is unchanged on the whole corpus: allow, ask or deny, and the row. It holds in each harness and switch setting the guard answers under: at least Claude Code with the gh environment, Codex, and Antigravity with and without its rewrite.
- **Both modes.** The guard reads every command as bash and as PowerShell and keeps both readings. A parse error in one mode never drops the other mode's reading, and an error is not by itself an allow or a deny. The failed mode is then read by our tokenizer, or line by line up to the error as bash runs it, never as no commands.
- **Time.** On each of CI's three OSes, the whole hook finishes in at most 2 s on these inputs:
  - each of the guard's adversarial 1 MB inputs;
  - each known slow input of the parser itself.

  It also adds at most 10 ms per call at the median over the ordinary corpus, load included.
- **Limits.** The parser fails closed on its own limits: stack depth, nesting, size and time. A parse past its budget denies.
- **Install.** The parser loads from the published one-npx bundle in CI's three jobs, under every harness in `harnesses/known.json`.
- **Supply chain.** Adoption updates the threat model's "Code that runs" entry. It pins the parser as `typecheck/` pins its tools: exact version, lockfile hash, no install scripts and the age rule. Each version bump gets the security pair.

Today's bar:

| Reader | Misses |
| --- | --- |
| The guard | 0 of the 721 calls bash ran; 0 against pwsh's AST, with 672 of 902 commands matching it exactly |
| sh-syntax | 3; it also rejects 36 inputs |
| tree-sitter-powershell | 43; one parse runs past 60 s |

Option B, adopting sh-syntax for bash alone, would come as its own spec on the sensitive route and must meet this bar.
