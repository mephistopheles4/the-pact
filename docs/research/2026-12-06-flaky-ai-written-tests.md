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

The CI figures cover gate runs 2026-11-28 to 2026-12-07, in UTC, as
`gh run list` returned them late on 2026-12-06 at UTC−5. Durations come
from the spec reporter's
per-test times in each failed job's log; passing runs' times come from the
same logs, where the failing job printed them. The Jhanglani category
figures (non-determinism, file I/O) could not be read verbatim and are left
out.
