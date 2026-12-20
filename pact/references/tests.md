# Test reliability lessons

Source: failures that happened in grimoire, a project built under the pact,
over about 25 flaky-test tickets and four sweeps, gathered on GRIM-527. Each
lesson names the tickets it comes from, where the source names any. A flaky
test is one that passes or fails on how busy the machine is, not on what the
code does.

Read it when you write or edit a test, or weigh one as evidence. A project's
own guide keeps its specifics: its runner, its shared wait helper, its skip
lists. A name from one language's library appears only as a marked example.

<!-- toc -->

- [Wait for the event, not for a time](#wait-for-the-event-not-for-a-time)
- [Timing and clocks](#timing-and-clocks)
- [Processes and platforms](#processes-and-platforms)
- [Concurrency and shared state](#concurrency-and-shared-state)
- [How guards were dodged, and what a text scan cannot see](#how-guards-were-dodged-and-what-a-text-scan-cannot-see)
- [Test design](#test-design)
- [Bringing these to a project](#bringing-these-to-a-project)

<!-- /toc -->

## Wait for the event, not for a time

What to do instead of a sleep or a deadline of the test's own, in this order:

1. Wait for what you check: poll for it, wait for the process to be gone, or
   wait for the promise or future, all under one shared hang limit.
2. For "nothing more comes": make something later happen on the same path,
   and see it arrive with nothing before it.
3. For "it does not wait": hold the slow part back, and check the answer
   comes first.
4. For the product's own times: a mocked clock, set before the service
   starts.
5. For a product limit on something that never comes: end that one product
   sleep at once from the test, rather than waiting it out.
6. For "it is fast": count the work (reads, parses, calls), not the time.
7. If none of these fits: name the test to the owner, with what you tried.

A shared wait has one long deadline that only ends a hang and says what it
waited for; no caller passes its own time. Give the runner a per-test
timeout and the CI job a time limit, so a hang fails and names its test (in
Node, `node --test` has no default timeout) (GRIM-334, GRIM-331).

## Timing and clocks

1. **Never assert elapsed time against a bound near normal run time, or near
   the code's own timeout.** Mock the timer and check behaviour at the
   deadline minus 1 ms and at the deadline. (GRIM-27, GRIM-296, GRIM-488)
2. **Mock the timers and the wall clock together.** Code that reads the
   clock twice drifts by a real millisecond under a half-mocked clock: a
   50 s wait ended at 49,999 ms. (GRIM-458, GRIM-391)
3. **If the code reads a clock, let it take one** (a `now()` it is handed,
   timer functions, or a setting). Change no shipped behaviour to do it.
   (GRIM-466, GRIM-391)
4. **Set the mocked clock before the service starts.** A mocked clear-timer
   clears no real timer, and the real one left keeps the test from ending.
5. **Read the clock once** and derive related timestamps from that read.
   Entries meant to be 1 ms apart got the same stamp. (GRIM-488)
6. **Logic keyed to a second or window boundary** flakes or hangs at the
   boundary: a rate test hung 6 hours when a send crossed a second. Test it
   on a fake clock. (GRIM-334)
7. **With fake timers, wait until the async consumer has taken the input,
   then tick.** Ticking first skips the work. (GRIM-412)
8. **A short product setting the test must beat is a hidden race.** A test
   waited 350 ms for a helper that exits after 600 ms idle, and failed on
   Windows. No scan for sleeps sees it. (GRIM-311, GRIM-491)

## Processes and platforms

1. **Windows reports a child's exit late.** After a kill or a refusal, wait
   for the exit; never assert it once. (GRIM-261, GRIM-454)
2. **On Windows, a dying process's file operations can land after the kill,
   or after an exit check says it ended:** a rename landed in 10 of 200
   rounds. Find and read in one retried step. (GRIM-152, GRIM-174)
3. **A kill or a process query on an exiting process can give a permission
   error or no answer.** Treat that as gone, in cleanup and in product code.
   A cleanup that throws fails every test in the file. (GRIM-454)
4. **A synchronous child-process call with no timeout can hang for ever.** A
   child deadlocked under WSL2 for 21 minutes, and the runner's own timeout
   cannot interrupt a synchronous block. Always pass a timeout, or start the
   child asynchronously (in Node, `spawnSync` or `execSync` with no
   `timeout`). (GRIM-468)
5. **Windows runners have a long CPU tail** (module load, process start).
   Size one suite-wide hang limit to the slowest platform, instead of raising
   limits one at a time. Find out first whether the time is CPU work or a
   real timer. (GRIM-459, GRIM-312)
6. **Install what the tests need in CI and in any dev container.** A test skipped
   for a missing tool (a browser) hid a hang. (GRIM-334)
7. **Keep socket paths short:** macOS caps them at 104 bytes, and its
   default temp folder is long.

## Concurrency and shared state

1. **Never scan or list the shared system temp folder.** Other test files
   run alongside. Make one temp folder per test. (GRIM-83)
2. **Don't count processes or registrations at a fixed moment.** Wait until
   the expected count holds. (GRIM-282, GRIM-261)
3. **Don't tear down a fixture (a link, a folder, a socket) before the code
   under test has used it.** Wait for its use. (GRIM-174)
4. **Clear the losing timer of a race between a result and a timeout, and
   bound every wait on close or exit.** (GRIM-83, GRIM-334)
5. **Serialise git work that shares a repository, and keep a failing tool's
   error output where a person can read it.** When two `git worktree add` runs
   hit one repository at once, one was refused under load. It never repeated
   locally (0 of 100), so the fix queued the repository's git work rather than
   guess the lock. (GRIM-524, GRIM-470)
6. **Assert the specific field, never a substring of a serialized object.** A
   timestamp or a process id contained the number the test looked for.
   (GRIM-262)

## How guards were dodged, and what a text scan cannot see

1. **An exception the author can grant themselves will be used.** About 80
   comments excused waits, and one of them failed. No comment lifts a rule;
   anything left over goes to the owner by name. (GRIM-491, GRIM-311)
2. **Timers hide in helpers.** About 157 sleeps sat behind one small helper,
   and about 120 private deadlines of 1.5 to 15 s. Renaming or spreading code
   over lines dodges a scan. Ban copies of the shared helpers by name.
   (GRIM-491)
3. **Once a sweep reaches zero, lock the guard at zero.** A ratchet that
   allows "the current count" lets new ones in. (GRIM-310)
4. **Write the rule in the contributor guide.** Unwritten rules come back: 37
   tests that pinned wording were removed and crept back. (GRIM-492)
5. **What a text scan still cannot see:** a name put together at run time; a
   timer in an imported file outside the scanned folders; a short time handed
   to the product as a setting; a count of event-loop turns standing in for a
   wait; a wait in another language; and a time passed in a name that is not
   a constant of the same file. Audit these by hand.

## Test design

1. **Assert order, causality, or a count of work, not a duration.** (GRIM-488,
   GRIM-491, GRIM-27)
2. **A "nothing came" wait cannot fail on a slow machine, but can pass without
   showing anything.** Prefer a later event on the same path, then check
   nothing came before it. (GRIM-491)
3. **Prove a race fix with a forcing change**: an injected delay or rename
   between the two steps, which fails before the fix and passes after, on
   every OS. (GRIM-174, GRIM-458)
4. **Measure before setting a bound:** median, slowest, and whether the time
   is fixed work or a Windows tail; about 10 times the slowest pass, or a
   fake clock. (GRIM-312, GRIM-459)
5. **A longer limit in place of a short one is a fix only when the limit does
   nothing but end a hang.** (GRIM-491)
6. **Call code in-process instead of starting a process per case, and share
   read-only fixtures instead of copying trees.** Fewer process starts are
   faster and hang less. (GRIM-83, GRIM-468, GRIM-493)
7. **Test behaviour, not source text.** Reading files as text is for copies
   that must agree, names that must exist, and document inputs. (GRIM-492)
8. **Check every test file is wired into the runner.** Seven files ran in no
   CI job. (GRIM-466, GRIM-373)

## Bringing these to a project

1. A per-test timeout and a CI job time limit, so hangs fail first.
2. One shared wait module, with a single long hang deadline and no
   caller-given times.
3. A guard that refuses timers, stopwatches, elapsed-time limits, the test's
   own deadlines, short timeouts and copies of the shared helpers, with no
   comment exception, locked at zero.
4. Injectable clocks in product code where tests must wait out a real window.
5. The rule written in the contributor guide, with the ordered alternatives
   above.
