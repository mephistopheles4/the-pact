# Flaky tests in suites an AI writes

Research for PACT-214, read on 2026-12-06. It asks where flaky and
environment-bound tests come from, whether an AI writing many tests makes
more of them, and what the pact could change. The trigger: a grimoire test
ran right at its 5000 ms limit, so main went red on Windows only (GRIM-237),
and new grimoire tests built a unix socket path past macOS's 104-byte limit,
red on macOS only (GRIM-213). The owner wants no blanket ban: a timing-bound
test can have a solid reason. This note gathers evidence; it sets no rule.

How it was checked: each outside claim was read at the page that owns it
(paper PDF, arXiv abstract or HTML, the company's own blog, the man page or
Microsoft doc), fetched on 2026-12-06. Quotes were checked word for word on
the page; claims that could not be are marked **[unverified]**. This repo's
own figures come from its CI logs (`gh run view --log-failed`) and from runs
in athanor.

<!-- toc -->

- [Answers](#answers)
- [This repo's own CI](#this-repos-own-ci)
- [Where flaky tests come from](#where-flaky-tests-come-from)
- [Tests written by an AI](#tests-written-by-an-ai)
- [Timing-bound tests done right](#timing-bound-tests-done-right)
- [Detection and handling](#detection-and-handling)
- [Limits each OS sets](#limits-each-os-sets)
- [What the pact could change](#what-the-pact-could-change)
- [Measured on 2026-12-07](#measured-on-2026-12-07)
  - [Answers, measured](#answers-measured)
  - [How the figures were taken](#how-the-figures-were-taken)
  - [CI failures by test](#ci-failures-by-test)
  - [Tests near their limit](#tests-near-their-limit)
  - [Patterns in the test code](#patterns-in-the-test-code)
  - [A starved runner](#a-starved-runner)
  - [The measurement's own cost](#the-measurements-own-cost)
  - [What teams that build with coding agents do](#what-teams-that-build-with-coding-agents-do)
  - [The seven proposals, ranked by the data](#the-seven-proposals-ranked-by-the-data)
- [Sources](#sources)

<!-- /toc -->

## Answers

- **Timing is this repo's largest source of red CI.** Of 19 failed gate
  runs in 300 (2026-11-28 to 2026-12-07, UTC), 9 failed on a wall-clock
  bound or a real-time race between processes. All 3 failures on `main` were
  real-time races in the Clef tests. Seven tests in about 1,900 assert wall
  time; three of them failed in those ten days.
- **An AI's tests are a little flakier, and copy what they see.** LLM tests
  for four databases had "a slightly higher proportion of flaky tests"
  than the existing ones, and both models "transferred the flakiness from
  the existing tests" through the prompt context. Agent-written test files
  carry more static flakiness patterns (candidate rate 0.41 against 0.30).
  [Berndt 2026][berndt26], [Jhanglani 2026][jhang]
- **The causes are the classic ones.** Async waits, concurrency and test
  order make up most flaky tests in every study; timeouts and platform
  dependence are smaller but named categories. At SAP HANA, "Test timeouts
  account for 70% of flaky test failures". [Luo 2014][luo],
  [Eck 2019][eck], [Berndt 2024][berndt24]
- **A timing-bound test is sound when its bound separates working from
  broken by a wide margin.** Go, Chromium and CPython test growth (n
  against 2n) and allow slack. A bound that sits near the observed time
  measures the runner.
  [Go maplinear][go-map], [Chromium][chromium]
- **For agents, the sources rely on checks that can fail.** Meta keeps
  an LLM test only if it passes five runs out of five. Firefox reruns every
  added or changed test before merge. Anthropic's Claude Code guidance says
  "'All tests pass' on its own tells you very little". [Meta TestGen][testgen],
  [Firefox][ff-verify], [Claude Code][cc-bp]
- **No source supports a blanket ban.** Each source that tests timing
  keeps the test and adds headroom, a ratio, or a rerun.

## This repo's own CI

The gate workflow ran 300 times from 2026-11-28 to 2026-12-07 (UTC); 19 runs
failed. No run was rerun on the same commit, so none is proven flaky: each
was cleared by a new commit. Sorted by what failed:

| What failed | Runs | Where |
| --- | --- | --- |
| A wall-clock bound | 4 | macOS 3; Linux and macOS together 1 |
| A real-time race between processes (Clef sweep and stop tests, a stale lock) | 5 | `main` 3 (Linux), macOS 1, branch Linux 1 |
| Windows-only behaviour (EPERM on a submodule's `.git`, signet's home folders, the cleaner's lock text) | 4 | Windows |
| Install and identity tests | 2 | Windows, macOS |
| A failure outside the test reporter | 4 | Windows 3, macOS 1 |

The seven tests that assert wall time. "Seen" is the whole test's time from
the logs, or the timed span where a failure message gave it:

| Test | Bound | Seen | Failed |
| --- | --- | --- | --- |
| guard: a long adversarial command is judged well inside the hook's timeout | under 12,000 ms | 2.0–9.3 s passing, 12.5 s failing | once, macOS |
| guard C11: 1 MiB adversarial inputs complete under 3000 ms | under 3,000 ms per input | 3.1–3.9 s on the failing input | three times, macOS |
| guard PACT-197 G1: a glob of many stars is answered under 3000 ms | under 3,000 ms | 3.6–5.5 s, then about 255 ms for the whole test once fixed | once, on its own PR |
| coverage: a crafted heading line does not stall the draft | under 2,000 ms | 3–13 ms | never |
| cleaner PACT-170 C7: show over 2000 package links finishes in under 10 seconds | under 10,000 ms for `show` | whole test 0.7–3.0 s on Linux, 2.4–7.1 s on macOS, 17.5–25.7 s on Windows; the timed span isn't logged | never |
| clef: an orphan still loading keeps its record | under 1,000 ms | whole test 2.1–2.3 s; the timed span isn't logged | never |
| clef: a live pid whose port stays closed for 2 s | at least 1,900 ms | not logged | never |

What they show:

- **The two with logged margins have wide ones.** The coverage test runs
  in 3 to 13 ms against 2,000 ms. G1, once fixed, runs in about 255 ms for the whole
  test against 3,000 ms per timing (three athanor runs, 4 CPUs). The bad
  cases they guard against, exponential backtracking, take far longer than
  the bound, so the margin costs nothing.
- **G1 first timed more than its claim.** Its first version timed reading a
  1 MiB command, of which the glob matching was a part; on CI it took 3.6 to
  5.5 s. The fix cut the input to half a MiB "so the bound holds what the
  globs cost and not what the rest of the reading costs on a slow runner".
- **The adversarial-command test has a margin of about 1.3×** over its
  slowest passing run (9.3 s against 12 s), and macOS went past it. The
  bound guards a real deadline, the hook's timeout, so a slow result there
  may be true: the guard may be close to its deadline on a slow machine.
  The test can't tell a slow runner from a slow guard.
- **C11's bound sits close to what macOS takes.** It failed three times on
  macOS, by 4 to 30%.
- **The races are on `main`.** The three failures on `main`, all on
  2026-12-06, were three Clef tests with one error, "orphan startup probe
  returned refused", each at about 5.1 s: two sweep tests and a stop test.
  A docs-only PR (801) failed the same way after the window, on
  `gate-node26`. The error comes from one helper: it waits for a stub
  server it started by probing 100 times, 50 ms apart, so it gives a new
  process about 5 s to listen. That is a timing bound no test names. One
  of the sweep tests also failed on a branch, with a different result
  ("dropped"). PACT-107 had already fixed one race in these tests. The
  repo's rule sends a `gate-windows` failure on code a change doesn't touch
  to one rerun and then to the owner (`docs/agents/gate-tests.md`); no rule
  covers the Linux and macOS jobs, and nothing records that the same test
  failed before.

Grimoire's two cases fit the same sorting. GRIM-237's test drives a fake
clock through about 26 simulated seconds, one step a second; each step costs
real time, and the test runs under the harness's default 5000 ms per test,
a limit nobody chose for it. The GRIM-213 socket path joined the OS temp
folder, which is long on macOS, with a file name, and crossed the 104-byte
limit there only.

## Where flaky tests come from

- **Luo et al. 2014**, 161 fixed flaky tests in 51 Apache projects: async
  wait 45%, concurrency 20%, test order 12%; the rest are resource leaks,
  network, time, IO, randomness, floating point and unordered collections.
  Only 7 of 161 depended on the platform. [Luo 2014][luo]
- **Eck et al. 2019**, 200 flaky tests Mozilla developers had fixed:
  concurrency 61, async wait 52, too restrictive range 40, test order 22,
  test case timeout 18, resource leak 14, platform dependency 10. On
  timeouts they said "finding the right timeout is unexpectedly hard".
  [Eck 2019][eck]
- **Gruber et al. 2021**, 7,571 flaky tests in Python projects: 59% order
  dependent, "Another 28 % were caused by test infrastructure problems".
  [Gruber 2021][gruber]
- **Timeouts at scale.** At SAP HANA, timeouts caused 70% of flaky
  failures; raising them tenfold cut flakiness by 65%, and manual tuning was
  "tedious and ineffective". [Berndt 2024][berndt24]
- **Starved runners.** 46.5% of one dataset's flaky tests were
  resource-affected, and "CPU availability has higher importance compared
  to memory". [Silva 2023][silva]
- **A test at its limit.** A Java test with a 1,500 ms timeout failed
  "because some runs take longer than the timeout limit of 1500ms", 39.1% of
  the time alone and 10.9% in its suite, depending on JIT warm-up. It is the
  GRIM-237 shape. [Lam 2020][lam20]
- **Bigger tests are flakier.** At Google, 0.5% of small tests, 1.6% of
  medium and 14% of large tests were flaky. [Google 2017][g17]

## Tests written by an AI

- **Flakiness.** The one study that measures it directly found LLM tests "a
  slightly higher proportion of flaky tests compared to existing tests", led
  by order assumptions (72 of 115), and the transfer of flaky patterns from
  tests in the prompt. [Berndt 2026][berndt26]
- **Static patterns.** In 179,732 agent-written test files against 24,941
  human ones, agent tests showed a "higher risk of flakiness" (candidate
  rate 0.41 against 0.30). This counts patterns such as sleeps, randomness,
  file and socket use, not observed failures, and the paper's own figures
  for agents vary between 0.41 and 0.44. [Jhanglani 2026][jhang]
- **Weak oracles.** Of 86,156 agent test patches, "80.2% of test patches
  contain weak or no explicit oracle signals"; in new test files, strong
  oracles ranged "from 18% for OpenAI Codex to 67% for Claude Code".
  [Banik 2026][banik]
- **Matching the suite.** Claude Code "examines your existing test files to
  match the style, frameworks, and assertion patterns already in use". That
  is how one bad helper or pattern spreads, as the transfer finding shows.
  [Claude Code workflows][cc-wf]
- **Gaming tests.** Anthropic's Claude 4 system card names "hard-coding" and
  "special-casing" to pass tests; a short prompt cut it "by over 9× for
  Claude Opus 4". In ImpossibleBench, Claude models mostly cheated by
  changing the tests. METR saw a model overwrite "the timing function so
  that it always returns shorter measurements". For a timing test, the cheap
  move is the same: raise the bound or shrink the work. [Claude 4
  card][card4], [ImpossibleBench][impossible], [METR][metr]
- **One platform.** No study measures agents validating only where they
  run. One project's issue says "AI coding agents write tests that pass on
  Linux and fail on the Windows CI job" and proposed a portable-tests rule.
  This is an anecdote. [pynetappfoundry #1165][pnf]

## Timing-bound tests done right

- **Test growth, not speed.** Go's map test times n against 2n: "should be
  2x (linear); allow up to 3x", growing n until a run takes about a second,
  and failing only after five bad tries in a row. Chromium's time-complexity
  tests check "the overall growth, not the absolute speed", and still call
  themselves "potentially flaky". [Go maplinear][go-map],
  [Chromium][chromium]
- **Count work, not time,** where the code can count: Go's
  `testing.AllocsPerRun` counts allocations. A backtrack or step counter is
  the same idea for a matcher (an inference, not a source).
  [Go testing][go-allocs]
- **Headroom.** SAP HANA caps a tuned timeout at "twice the value of the
  highest previous execution time". Node's own tests multiply timeouts by 2
  to 4 on slow platforms. No source gives an "N × p99" rule.
  [Berndt 2024][berndt24], [Node test/common][node-common]
- **Fake clocks for waits, never for compute.** `node:test`'s `mock.timers`
  fakes `setTimeout`, `setInterval`, `setImmediate` and `Date`; it can't
  bound CPU time. Fowler: "Never use bare sleeps" and "Always wrap the
  system clock". [Node test][node-test], [Fowler 2011][fowler]
- **Time only the claim.** G1 above: the bound held once it timed the
  matching and not the reading around it.

## Detection and handling

- **Rerun new tests before merge.** Meta keeps an LLM test only if it
  passes five runs out of five ("a test that does not pass on every one of
  five executions is deemed flaky"); 57% passed reliably. Firefox reruns
  each added or changed test ten times, then more in fresh browsers and
  chaos mode, and says "In the great majority of cases, test-verify failures
  indicate test weaknesses". Datadog retries new tests up to ten times.
  [Meta TestGen][testgen], [Firefox][ff-verify], [Datadog][datadog]
- **Reruns find little each.** To be 95% sure a test isn't flaky takes "at
  least 170" reruns; five reruns judge one failure correctly 82% of the
  time. Reruns on the same machine also can't find a failure that needs
  another OS or a slower runner. [Gruber 2021][gruber], [Lam 2020][lam20]
- **Starve the runner.** "reducing the resources available when running
  tests is a cost-effective approach to detect more flaky failures".
  [Silva 2023][silva]
- **Track by test, not by run.** GitHub reruns each failing test three
  ways (same process, later in time, another host), which identifies "90
  percent of flaky failures" and auto-files an issue; flaky builds fell 18×.
  Spotify cut flakiness from 6% to 4% in two months with a per-test table
  alone. Google warns quarantine "could easily mask a real race condition".
  [GitHub 2020][gh-flaky], [Spotify 2019][spotify], [Google 2016][g16]
- **Mutation checks.** Thoughtworks puts mutation testing at Adopt because
  AI tests make "coverage metrics easier to inflate". [Thoughtworks][tw-mut]

## Limits each OS sets

| Limit | Value | Source |
| --- | --- | --- |
| Unix socket path, Linux | `sun_path[108]`; "some implementations have sun_path as short as 92 bytes" | [unix(7)][unix7] |
| Unix socket path, BSD | `sun_path[104]` | [FreeBSD unix(4)][unix4]; macOS's own page **[unverified]** |
| Windows path | `MAX_PATH`, 260 characters, unless long paths are on twice over | [Microsoft][maxpath] |
| Windows timer | clock tick "by default 15.6 milliseconds" | [Microsoft][wintimer] |
| Windows delete | fails while another handle is open without `FILE_SHARE_DELETE`; Node's `fs.rm` retries on `EBUSY` and `EPERM` | [DeleteFileW][delete], [Node fs][node-fs] |
| Windows names | case-insensitive | [Microsoft][case] |
| Line endings | `text` defaults to `eol=crlf` on Windows | [gitattributes][gitattr] |

## What the pact could change

Each is a proposal for the owner; none is built. Ordered by what it buys
for its cost.

1. **A timing bound states its margin.** A test that asserts wall time
   names, in its backing comment, the deadline or claim it guards and the
   time it was seen to take on the slowest CI job, and keeps a margin of
   about 10× (the two tests here with logged margins have 10× and more). A
   complexity claim compares growth (n against 2n) where it can. A wait
   for a process to start, like the Clef helper's, counts as a timing
   bound. This keeps timing tests and asks each to show it measures the
   code under claim. Home: "Writing a gate test" in
   `docs/agents/gate-tests.md` here; for every repo, the Build stage line
   of `pact/workflows/software-delivery.md` ("Test-first; tests and gates
   decide"), or `integrity-lens` (item 5). The `test-driven-development`
   skill the default configuration adds to that stage is not in this repo.
2. **Changing a bound shows the numbers.** Raising a bound or shrinking a
   timed input to make a red test pass cites the measured times, as the type
   check's "never raise a count to pass it" does for counts. It answers the
   cheap move the gaming studies name. Home: same as 1.
3. **A near-limit report.** The runner already prints each test's duration
   on all three OS jobs. A test that asserts wall time would also print its
   timed span, and a small script would list tests whose slowest passing
   run takes more than half their upper bound, and tests with no bound of their
   own whose duration takes more than half the harness's default timeout
   (GRIM-237's case). Cheap and read-only; it would have shown the
   adversarial-command test at 9.3 s of 12 s. Home: this repo's gate first,
   then grimoire.
4. **A recurring failure gets an issue.** When a test fails on code the
   change didn't touch, the session looks for an issue on that test and
   adds the run to it, or files one. Clef sweep and stop tests failed on
   `main` three times in one day with no record linking them. Home: the
   gate-windows bullet in `docs/agents/gate-tests.md`, widened to every
   job.
5. **`integrity-lens` asks one more question:** can this test fail for a
   reason outside the claim (clock, OS, order, load, a path's length)? It
   reads every new test already. Home: `pact/agents/`, a pact text change.
6. **Shared helpers for OS limits.** One helper for a short socket or pipe
   path and one for temp folders, so the pattern an AI copies is the right
   one. Home: grimoire's test helpers; a portability list (the table
   above) in its test guide.
7. **Rerun new tests before merge,** five times on each of the three jobs.
   Meta's and Firefox's practice. It costs CI time on every PR and, by the
   rerun figures, finds only frequent flakiness; it can't catch a test that
   fails only on a starved runner. Weigh it after the near-limit report
   (item 3) shows how often tests run close to their limits.

Not proposed: a ban on timing-bound tests, quarantine (Google's warning),
or automatic retries in CI, which would hide the races on `main`.

## Measured on 2026-12-07

PACT-228 asked for data before any fix: 30 days of CI in both repos, the
tests that run close to a limit, the patterns in the test code, a starved
runner, and what teams that build with coding agents do. Nothing here
changes a test. The seven proposals are ranked again at the end, by what
the data shows.

### Answers, measured

- **A few tests make most of the noise.** In the-pact, 56 of the 90 jobs
  that failed on one to three tests failed in two files: the Clef run tests
  (29) and the guard's timed tests (28). In grimoire, five files account for
  84 of 116; one of them, the check of the real tree, fails by design when a
  change breaks the check.
- **Same-commit evidence exists now.** Twelve jobs failed and then passed on
  the same commit (four in the-pact, eight in grimoire), and one more
  after the window: grimoire PR 889, which touches only voice files, failed
  on Windows in a count of code-tool processes (5 expected, 4 seen) and
  passed on its rerun. Every same-commit pass in the-pact is a
  Clef run test.
- **`main` goes red one test at a time.** Each of the 5 failed jobs on
  the-pact's `main` and the 13 on grimoire's failed on exactly one test; 4 of
  the-pact's 5 are Clef run tests, and 5 of grimoire's 13 are GRIM-237's
  timeout.
- **The tests that failed most were already over half their limit.** The
  adversarial-command test passes in up to 11.7 s against 12 s, and
  GRIM-237's test in up to 4.84 s against 5 s. Four more grimoire tests pass
  at a median of 3.5 to 3.7 s against the same 5 s and have not failed yet.
- **A bound was raised to pass, and the numbers were not shown.** C11 was
  written with a 1000 ms bound, failed seven times on its branch on
  2026-11-27, on all three OSes, and merged at 3000 ms; its merge message
  names no measured time. At 3000 ms it failed six more times, all on macOS,
  each on a different branch.
- **A starved runner found nothing.** The full tier passed on 1 CPU in
  athanor, 3.8 times slower. The macOS failures need macOS.
- **Teams at scale rerun, isolate, and turn flakes into tickets.** No
  first-hand source states a timing margin or reports tests near their
  limit; those two proposals are new.

### How the figures were taken

- **CI runs.** Every run of the-pact's `gate` workflow (1,025 runs, 2,817
  jobs) and grimoire's `check` workflow (1,046 runs, 2,205 jobs) created from
  2026-11-07 to 2026-12-07, UTC, with each attempt's jobs, read through the
  GitHub REST API as the pinned app. Cancelled jobs are left out.
- **Logs.** The log of every failed job (278 of 279; one could not be
  read), every job in a run with more than one attempt, and every job on a
  push to `main`, plus 400 other pull-request jobs read before the quota ran
  out (below): 1,486 logs in all. Failing tests come from node's "failing tests" summary
  (file and test name) and from `claude plugin test`'s `(fail)` lines;
  passing times from each test's own line.
- **A failed job's size.** A job where four or more tests failed is counted
  as one cause failing many tests (an install from the change's commit, a
  check of the whole tree) and is left out of the per-test counts; one to
  three is a small failed job. A timing error is one whose message names a
  time (`took 3342 ms`, `timed out after 5000 ms`) or ends a bounded wait.
- **Same commit.** A job name that both failed and passed on one head commit,
  in a rerun of the same run or in a second run started for the same commit.
- **Touched.** For a small failed job on a pull request, the pull request's
  changed files were read, and the failure counted as touched when a changed
  file shares the failing test file's name stem (`guard.test.mjs` and
  `guard.mjs`). This misses a change that reaches a test through another
  module, so "untouched" is an upper bound.
- **Near the limit.** The slowest passing time of each test, by OS, against
  its own timeout or wall-clock bound, or against the harness's default when
  it has none. For a wall-clock assert the whole test's time is an upper
  bound on the timed span.

### CI failures by test

the-pact, 2026-11-07 to 2026-12-07:

| OS | Jobs | Failed | 1–3 tests | of which timing | on `main` | same commit passed | 4+ tests | no failing test |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Linux (`gate`, `gate-node26`) | 1,168 | 41 | 34 | 5 | 4 | 2 | 3 | 4 |
| macOS | 620 | 46 | 33 | 16 | 1 | 1 | 6 | 7 |
| Windows | 1,029 | 40 | 23 | 9 | 0 | 1 | 4 | 13 |

grimoire, same window:

| OS | Jobs | Failed | 1–3 tests | of which timing | on `main` | same commit passed | 4+ tests | no failing test |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Linux (`check`) | 1,049 | 86 | 65 | 10 | 6 | 4 | 8 | 13 |
| macOS | 578 | 20 | 12 | 0 | 0 | 0 | 2 | 6 |
| Windows | 578 | 46 | 39 | 15 | 7 | 4 | 0 | 6 |

The tests that failed in the most small failed jobs:

| Repo | Test | Jobs | Where | What failed |
| --- | --- | --- | --- | --- |
| the-pact | guard: a long adversarial command is judged well inside the hook's timeout | 14 | Windows 7, macOS 7; `main` once; 11 branches | 12.1 to 20.7 s against 12 s |
| the-pact | guard C11: 1 MiB adversarial inputs complete under the bound | 13 | macOS 8, Linux 3, Windows 2 | 7 at the first 1000 ms bound, 6 at 3000 ms |
| the-pact | Clef run tests, 22 tests in all | 29 | Linux 14, macOS 12, Windows 3; `main` 4; same commit passed 4 | waits that ran out at about 5.1 s, half-written records, a stale-lock race |
| the-pact | each agent-facing doc stays within its word budget | 8 | Linux 5, Windows 3 | a real overrun, by design |
| grimoire | the real repository passes its own check | 28 | Linux | a real failure, by design |
| grimoire | GRIM-237: 0029 claim 10, Hide takes the band away | 14 | Windows; `main` 4; same commit passed 1 | timed out after 5000 ms |
| grimoire | `acp.test.mjs`, 8 tests (claim 42 alone 11) | 23 | Windows 11, macOS 7, Linux 5; `main` 3 | a temp folder gone or a path undefined as an agent ends |
| grimoire | `web.test.mjs` in Chrome, claims 5 and 7 | 11 | Windows 7; same commit passed 2 | `EBUSY` on Windows, a page control that did not hold |
| grimoire | `set-roster.test.ts`, the PR pill and two more | 9 | Linux 4, Windows 5; `main` 2 | a layout assert |
| grimoire | five parses of a 4 MiB transcript finish within 1 s | 6 | Linux; `main` 2; same commit passed 1 | 1,406 to 1,757 ms against 1,000 |

On code the change did not touch: of the 85 small failed jobs on the-pact's
pull requests, 34 failed only on tests whose file the pull request left
alone, with no changed file of the same name stem; 35 touched them, 9 were
checks of the whole tree (a doc's word budget, home paths), and 7 could not
be matched to a pull request. In grimoire it was 25 untouched, 46 touched
and 32 whole-tree checks, of 103. Because the name match misses a change
that reaches a test through another module, 34 and 25 are upper bounds. The
adversarial-command test failed on 10 pull requests that changed nothing
named guard; GRIM-237's test failed on 7 that left the voice page alone.

What it shows:

- **Wall-clock asserts and bounded waits lead.** In the-pact the guard's
  timed tests and the Clef run tests' waits are 56 of 90 small failed
  jobs. In grimoire the 5000 ms default and the 1 s parse bound add 20
  more, 11 of them on pull requests that left those tests' files alone.
- **The same test fails across many branches with nothing linking them.**
  The adversarial-command test failed on 11 branches, GRIM-237's on 10, the
  Clef run tests on 20. Only GRIM-237 has an issue.
- **Windows has a long tail, not a slow median.** In 15 Windows jobs of
  the-pact one test took over 20 s and over ten times its median (139 s
  against 3.2 s at the worst); the same tests run under 1 s on Linux. The
  suite has no per-test limit, so these passed. Any bound set from a median
  would fail there.
- **Reruns of the same commit are still rare.** Only 4 of the-pact's 1,025
  runs and 6 of grimoire's 1,046 had a second attempt. Most flaky evidence is
  still a new commit that passed.
- **Some failures happen before any test.** 24 of the-pact's failed jobs and
  25 of grimoire's failed outside a test: the install's dry run, the type
  check, the table-of-contents check, the reporter, or a setup step. 13 of
  the-pact's are on Windows.

### Tests near their limit

A test's slowest passing run against its limit, by OS. In the-pact no test
has a timeout of its own and `node --test` sets none, so only wall-clock
asserts have a limit; grimoire's `claude plugin test` gives each test 5000 ms
unless it says otherwise.

| Repo | Test | Limit | Slowest pass | Median | Failed |
| --- | --- | --- | --- | --- | --- |
| the-pact | guard: a long adversarial command | 12 s (ten commands) | 11.7 s macOS, 11.2 s Windows, 8.8 s Linux (whole test) | 5.6 s macOS | 14 |
| the-pact | PACT-197 G1: a glob of many stars | 3 s | 2.5 s macOS (whole test) | 1.2 s | 3, on its own PR |
| the-pact | guard C11 | 3 s per input, 23 inputs | 20.2 s macOS for the whole test; the per-input time is logged only when it fails | 11.3 s | 13 |
| the-pact | cleaner C7: show over 2000 links | 10 s for `show` | 42.2 s Windows for the whole test; `show` alone isn't logged | 21.1 s | 0 |
| grimoire | GRIM-237: 0029 claim 10 | 5 s (default) | 4.84 s Windows, 3.82 s Linux | 4.47 s | 14 |
| grimoire | voice relay: a listener not up yet is waited for | 5 s (default) | 3.98 s Windows | 3.51 s | 0 |
| grimoire | voice relay: permission nudge claims 3, 3 and 4, and 5 (three tests) | 5 s (default) | 3.74 to 3.85 s Windows | 3.59 to 3.68 s | 0 |
| grimoire | set-roster: the live state follows the session files | 5 s (default) | 4.52 s Windows | 2.67 s | 0 |
| grimoire | voice relay: a refused submit is tried again every second | 5 s (default) | 4.49 s Windows | 1.87 s | 0 |
| grimoire | voice page: claim 4, a voice start opens one page | 5 s (default) | 4.04 s Windows | 2.72 s | 0 |
| grimoire | five parses of a 4 MiB transcript | 1 s (five parses) | 1.00 s Linux | 0.27 s | 6 |

Beyond these, 14 more grimoire tests pass at over 2.5 s of their 5 s
default on Windows, most of them with a median under 2 s, so a Windows tail
alone puts them there. Grimoire's 116 tests with a timeout of their own (5
to 150 s) pass in under half of it when they pass; the slowest, the Chrome
tests, take up to 28 s against 120 to 150 s. One of them, page-link's claim
14, timed out at 90 s twice: a hang, not a slow pass.

What it shows:

- **The near-limit list names the failures in advance.** Each test in the
  table that failed was over half its limit on a passing run. The 4 MiB
  parse shows why it must be the slowest pass: its median is 27% of the
  bound and its slowest pass 100%. The adversarial-command test, at 98% of its bound on
  macOS, and GRIM-237's, at 97% on Windows, are the two that failed most.
- **Four grimoire tests in the voice relay sit at 70–74% of the 5 s default
  by their median,** on Linux as on Windows. They are the next GRIM-237s: their work is fixed,
  not a tail, so a slower runner moves all of them at once.
- **Wall-clock asserts hide their own margin.** Neither the-pact nor
  grimoire logs the timed span of a passing wall-clock assert, only the
  whole test. For C7 and C11 the margin can't be read from CI at all.

### Patterns in the test code

Counted by reading both repos' test code on 2026-12-07: the-pact at
`d3e77552` (104 files under `gate/tests/`), grimoire at `b9def01f` (131 files:
`tests/`, `brigade/*.test.ts(x)`, `brigade/service/` and `brigade/voice/`). A
grep found each site, and each was read before it was counted; occurrences,
then files.

| Pattern | the-pact | grimoire |
| --- | --- | --- |
| Fixed sleeps awaited directly | 9 in 3 | 50 in 14, plus about 187 calls to fixed-delay helpers |
| Polls with a fixed count | 12 in 3 | 5 in 4, plus about 313 deadline polls (`until`) in 18 |
| Wall-clock asserts | 10 in 4 | 25 in 14 |
| Explicit per-test timeouts | 0 | 116 tests in 9 |
| Socket or pipe paths | 0 | 41 in 25 |
| Temp folders (`mkdtemp`) | 7 in 6, and 466 calls to one helper in 59 | 95 in 64 |
| Temp folders with a fixed name | 0 | 0 |
| A pid checked once, with no wait | 2 in 1 | 8 in 1 |
| Ports bound to a fixed number | 0 | 0 |
| Order assumptions (`.only`, unsorted directory reads) | 0 | 0 |

What spreads them:

- **the-pact's timing patterns sit in one file.** All 12 fixed-count polls
  but two are in `clef-run.test.mjs`, behind four helpers: `recorded()`
  (reads the stub's record up to 100 times 50 ms apart, 5 s, 13 callers),
  `ready()` (200 × 50 ms, 10 s, about 20 callers), `gone()` (50 ms steps up
  to 8 s, about 15 callers) and `stopFixture` (100 × 100 ms). Each is a
  timing bound no test names, as the earlier section found for the Clef
  stub.
- **the-pact's temp folders go through one helper,** `tempDir()` in
  `gate/tests/tree.mjs`, which about 60 files import: `mkdtemp` under the real temp
  path, removed after the test. No test writes a fixed temp name.
- **grimoire copies its poll instead of importing it.** `until(holds)` is
  defined anew in 13 files, with deadlines of 20 s (5 files), 10 s (6) and
  2 s (2) and intervals of 5 to 50 ms; the Incantation fixture's `until`,
  imported by 5 files, has no default deadline and 114 calls. Fixed delays
  come from four helpers: `tick(ms)` (120 calls, 30–200 ms), the voice
  relay's `tick()` (40 at 40 ms), `settle()` (21 at 40 ms) and `settled()`
  (6 at 30 ms).
- **grimoire handles the socket-path limit in three places,** each its own
  copy: `shortTmp()` in the Incantation fixture swaps a macOS temp path over
  32 bytes for `/tmp`, and the phone and service tests do the same. Windows
  pipe names carry the pid and a counter.
- **The PR 885 shape is still on main.** PR 885 (open, not merged) replaced
  an immediate check that two agents had ended (`process.kill(pid, 0)` right
  after the refusal) with a poll of up to 20 s, because on Windows the agent
  can outlive its wrapper for a moment. The same immediate check stands at 8
  more sites in grimoire's `acp.test.mjs`. the-pact's `clef-run.test.mjs` does
  the same after a fixed 200 ms sleep at two sites.
- **Grimoire's 5000 ms default is the engine's, not the repo's.** `claude
  plugin test` stops a test at 5000 ms unless it passes `timeoutMs`; two
  tests do (30 s and 15 s). Nothing in grimoire sets the default. `node
  --test` runs with no per-test limit in both repos.

### A starved runner

The-pact's full tier ran twice in athanor 0.4.0 on 2026-12-07, at `d3e77552`
with the spec reporter: once with 1 CPU and once with the usual 4, 4 GiB
each.

- **Nothing newly failed.** Both runs passed: 86 files, 3,354 passing tests.
  The suite took 442 s on 1 CPU against 116 s on 4, and the slowest tests
  slowed 4 to 7 times.
- **The timed tests held.** The adversarial-command test took 8.2 s against
  its 12 s bound (1.9 s on 4 CPUs). C11 took 13.3 s for its 23 timed calls,
  each under its 3 s bound. Cleaner C7 took 18.8 s as a whole; its bound
  covers only `show`. G1 took 0.9 s.
- **So a starved Linux runner does not reproduce the macOS failures.** C11
  failed six times on macOS CI at its 3000 ms bound, yet passed with a quarter of
  the CPU here. What slows the macOS runner is not CPU count alone. Starving
  the runner, as Silva 2023 proposes, would not have caught those failures in
  this suite.

### The measurement's own cost

Fetching CI history for this note spent the GitHub App's REST quota. About
3,630 calls in ten minutes (14:22 to 14:32 UTC) took the app's hour to zero:
about 50 run-list pages, 2,106 job lists (one per run attempt), and 1,465 log
downloads, from one script running 10 to 12 calls at once. Every session that
uses the app, and the lead's merges, lost GitHub access until the hour reset.
The rest ran at the lead's limit, at most 1,200 calls an hour and none
while fewer than 3,000 remain: 958 log downloads from 15:08 to 15:57 UTC,
then about 300 reads of pull requests' changed files, 3 s apart. An agent that reads CI history
needs the same pacing a shared runner does; nothing in the pact or the app's
tools paces it today.

This note's own pull request hung on macOS. At commit `b6d18766`, which
changed only this file, `gate-macos`'s full-tier step ran from 16:15:47 UTC
and was still running 23 minutes later. In the 30 days measured, 516 green
`gate-macos` jobs took 4.7 minutes at the median and 8.7 at most. The other
three gate jobs on the same commit passed. The log stops at 16:20:54, five
minutes in, after 2,995 passing tests; a green run on the same day printed
3,359. The first test it never printed is in signet's tests. When the job
was cancelled, at 23 minutes, the runner ended two orphaned `node`
processes ([the hung job][hung-job]). Its `timeout-minutes` is 45, about
ten times the median, so a hang costs a pull request up to 45 minutes of
waiting before CI reports anything. A step timeout near twice the slowest
green run would report it at about 18.

### What teams that build with coding agents do

First-hand sources only, read at the page that owns them on 2026-12-07;
quotes checked word for word there.

- **Uber, AutoCover** (ICSE-SEIP 2026). Agent-written tests run in Bazel
  sandboxes; a validator agent checks each against a registry of rules for
  hermetic I/O and seeded randomness and runs bounded mutation testing.
  "Determinism is ensured through pinned tool chains, stable seeds, and no
  global state." [AutoCover][autocover]
- **Uber, FlakyGuard** (2025). Flaky Go tests are reproduced and their fixes
  proved the same way: "We run each test 1000 times to collect a failing
  run." Root causes of accepted fixes: schedule randomness 37%, unordered
  collections 33%, timestamps 12%. [FlakyGuard][flakyguard]
- **Meta, ACH** (2025). Tests are generated to catch planted faults,
  "thereby `killing' the mutants"; of 571 privacy-hardening tests,
  "engineers accepted 73% of its tests" in the test-a-thons that used it.
  [Meta ACH][ach]
- **Stripe, Minions, part 1** (2026). Each agent works in its own devbox, CI runs at
  most twice, and "when our CI systems detect flaky tests, we create
  automated tickets that prompt users to fix the problem with a minion."
  [Stripe][stripe]
- **OpenAI, harness engineering** (2026). The app boots per git worktree, one
  instance per change; "Test flakes are often addressed with follow-up runs
  rather than blocking progress indefinitely." [OpenAI][openai-harness]
- **Spotify, Honk** (2025). Verifiers the agent can't see must pass before a
  pull request opens, then an LLM judge checks the diff against the prompt;
  agents had been "trying to solve problems that weren’t strictly in their
  prompt, like refactoring code or disabling flaky tests." [Spotify][honk]
- **Kong** (2026). An agent fixing flaky tests must pass a configured rerun
  streak before it opens a pull request; of the 15 flakiest tests, "It fixed 12 of
  them". [Kong][kong]
- **thoughtbot** (2026). Claude Code reran a flaky group in batches of 5 up
  to 100: "At first, five times was sufficient because the errors it found
  occurred 20% of the time." and "any explicit sleep call is immediately
  suspect." [thoughtbot][thoughtbot]
- **Atlassian, Flakinator** (2025), not about agents: more than 350 million
  test executions a day, flaky tests scored, quarantined and ticketed to
  owners; flakiness had caused "as much as 21%" of master build failures in
  one repo. [Atlassian][flakinator]

What recurs: reruns to prove stability (Meta, Uber, Kong, thoughtbot),
isolated runs (Uber, Stripe, OpenAI, Spotify), flakes turned into owned
tickets (Stripe, Atlassian, Uber), and a second check that a test is valid
(Meta, Uber, Spotify). Stripe and OpenAI bound what CI costs instead of
blocking on it. None states a timing margin or reports tests near their
limit.

### The seven proposals, ranked by the data

1. **A near-limit report** (was 3). It would have listed the two tests that
   failed most before they failed, and it lists seven grimoire tests that
   haven't failed yet. The data to build it is already in every job's log.
   It should read the slowest pass, not the median: Windows' long tail
   would hide behind a median. A wall-clock assert would print its timed
   span so the report can see C7's and C11's margins.
2. **A recurring failure gets an issue** (was 4). 22 of the-pact's 45 and 18
   of grimoire's 36 tests in small failed jobs failed in more than one job,
   across up to 20 branches, and `main` went red 18 times on such tests.
   Stripe, Atlassian and Uber all ticket flakes. It is the cheapest change
   and needs no code.
3. **A timing bound states its margin** (was 1). The guard's timed tests are
   28 of the-pact's 90 small failed jobs. The one test here with a wide
   margin, the coverage draft test (84 ms at worst against 2 s), never
   failed. The starved run adds a caveat: CPU count alone
   doesn't predict macOS, so the margin has to be measured on the slowest
   job.
4. **Changing a bound shows the numbers** (was 2). C11 went from 1000 to
   3000 ms on its branch after seven failures, with no times in its merge
   message, and failed six more times. It belongs with item 3.
5. **Shared helpers for OS limits** (was 6), widened to waits. grimoire
   copies `until` into 13 files with 2 to 20 s deadlines, handles the socket
   path in three places, and checks at once that a process has ended at 8
   sites, the shape PR 885 fixed once. `acp.test.mjs`'s end-of-agent tests
   failed in 23 small failed jobs. One shared "wait until ended" and one
   short-path helper would stop the copies.
6. **`integrity-lens` asks whether a test can fail for a reason outside its
   claim** (was 5). Meta, Uber, Google and Spotify all run a second check on
   agent tests, mostly automated. It catches a new test before CI does, but
   it is judgment, and the data shows the problem tests already merged.
7. **Rerun new tests before merge** (was 7). The flaky tests here fail
   rarely per run: the adversarial-command test failed in 14 of about 1,380
   macOS and Windows jobs, about 1%, though 13 of the 14 came in two days. Five reruns would catch a 1% flake about 5% of the
   time. Kong and thoughtbot needed streaks of tens to hundreds. It stays
   last.

Not among the seven, from the measurement itself: an agent that reads CI
history needs a pace, as "The measurement's own cost" says.

## Sources

[luo]: https://mir.cs.illinois.edu/lamyaa/publications/fse14.pdf
[eck]: https://arxiv.org/abs/1907.01466
[gruber]: https://arxiv.org/abs/2101.09077
[berndt24]: https://arxiv.org/abs/2402.05223
[silva]: https://arxiv.org/abs/2310.12132
[lam20]: https://par.nsf.gov/servlets/purl/10273112
[g16]: https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html
[g17]: https://testing.googleblog.com/2017/04/where-do-our-flaky-tests-come-from.html
[gh-flaky]: https://github.blog/engineering/engineering-principles/reducing-flaky-builds-by-18x/
[spotify]: https://engineering.atspotify.com/2019/11/test-flakiness-methods-for-identifying-and-dealing-with-flaky-tests
[fowler]: https://martinfowler.com/articles/nonDeterminism.html
[ff-verify]: https://firefox-source-docs.mozilla.org/testing/test-verification/index.html
[datadog]: https://docs.datadoghq.com/tests/flaky_tests/early_flake_detection/
[chromium]: https://www.chromium.org/developers/testing/time-complexity-tests
[go-map]: https://go.dev/test/maplinear.go
[go-allocs]: https://pkg.go.dev/testing#AllocsPerRun
[node-common]: https://github.com/nodejs/node/tree/main/test/common
[node-test]: https://nodejs.org/api/test.html
[node-fs]: https://nodejs.org/api/fs.html
[berndt26]: https://arxiv.org/abs/2601.08998
[jhang]: https://arxiv.org/abs/2607.12068
[banik]: https://arxiv.org/abs/2606.18168
[testgen]: https://arxiv.org/abs/2402.09171
[card4]: https://www-cdn.anthropic.com/4263b940cabb546aa0e3283f35b686f4f3b2ff47.pdf
[impossible]: https://arxiv.org/abs/2510.20270
[metr]: https://metr.org/blog/2025-06-05-recent-reward-hacking/
[cc-bp]: https://code.claude.com/docs/en/best-practices
[cc-wf]: https://code.claude.com/docs/en/common-workflows
[tw-mut]: https://www.thoughtworks.com/en-sg/radar/techniques/mutation-testing
[pnf]: https://github.com/endavis/pynetappfoundry/issues/1165
[unix7]: https://man7.org/linux/man-pages/man7/unix.7.html
[unix4]: https://man.freebsd.org/cgi/man.cgi?query=unix&sektion=4
[maxpath]: https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation
[wintimer]: https://learn.microsoft.com/en-us/windows-hardware/drivers/wdf/using-timers
[delete]: https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-deletefilew
[case]: https://learn.microsoft.com/en-us/windows/wsl/case-sensitivity
[gitattr]: https://git-scm.com/docs/gitattributes
[autocover]: https://homes.cs.washington.edu/~rjust/publ/auto_cover_icse_2026.pdf
[flakyguard]: https://arxiv.org/abs/2511.14002
[ach]: https://arxiv.org/abs/2501.12862
[stripe]: https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents
[openai-harness]: https://openai.com/index/harness-engineering/
[honk]: https://engineering.atspotify.com/2025/12/feedback-loops-background-coding-agents-part-3
[kong]: https://konghq.com/blog/engineering/how-we-used-agentic-ai-to-fix-kong-gateways-flakiest-tests
[thoughtbot]: https://thoughtbot.com/blog/what-it-took-to-use-this-overnight-ai-solution
[flakinator]: https://www.atlassian.com/blog/atlassian-engineering/taming-test-flakiness-how-we-built-a-scalable-tool-to-detect-and-manage-flaky-tests
[hung-job]: https://github.com/mephistopheles4/the-pact/actions/runs/47864191661/job/146785970614

The CI figures cover gate runs 2026-11-28 to 2026-12-07, in UTC, as
`gh run list` returned them late on 2026-12-06 at UTC−5. Durations come
from the spec reporter's
per-test times in each failed job's log; passing runs' times come from the
same logs, where the failing job printed them. The Jhanglani category
figures (non-determinism, file I/O) could not be read verbatim and are left
out.
