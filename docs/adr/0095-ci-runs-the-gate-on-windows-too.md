# CI runs the gate on Windows too

The `gate` workflow runs the install dry run and the `full` tier on Windows as well as on Linux and macOS. Its `gate-windows` job, on `windows-2025`, is a required check on `main`. With `gate` and `gate-macos` passing on the reviewed head, it is the Test evidence ([gate tests](../agents/gate-tests.md)), so no local Windows run is needed.

## What the job is

- **Its steps** are checkout, setup-node on Node 24, the fetch of the pact's packages, the dry run, `full`, and the check of the packages' signatures. Every action is pinned to the same commit as in the other jobs.
- **Its run steps set `shell: bash`,** Git Bash on the runner, so the `env -u NODE_OPTIONS` lines are the same in every job. pwsh, the runner's default, would not run them.
- **No matrix.** A matrix renames the required check `gate` to `gate (ubuntu-24.04)`, which would leave the required check never reporting. Each job keeps its own id and name.
- **No `if:` and no `continue-on-error`.**
- **Its dry-run step also makes a real Claude folder** with a plain subfolder in the runner's throwaway home, so the installer's guards against a project that is, or sits inside, the real Claude folder run on Windows in CI.
- **Its temp folder is on the checkout's drive.** The dry run and the suite point `TEMP` and `TMP` at a folder under `RUNNER_TEMP` and print it. The installs write most of their files there, and the job runs faster with it on that drive. That drive may give no short 8.3 names, so the tests that need one make their folder on a drive that does.
- **Its full step checks its skips.** It runs `full --skips gates/tests/windows-skips.txt`, and the runner fails a passing run unless it skipped exactly the tests that list names, by test file and name. A new Windows skip is then a reviewed change to the list. A line added for a test that guards the installer's link, path or file handling goes to the owner. A list line out of its shape refuses the run by its line number, so a file named by mistake is never echoed.
- **Its time limit only ends a stuck job.** It is a roomy round number, well above any healthy run, so a slow runner never cancels one, and well below GitHub's 6 hours. It doesn't watch for a slowdown. The other jobs' limits follow the same rule.
- **One concurrency group for the file:** `gate-` and, on a pull request, its ref, else the commit. A newer push to a pull request cancels its older run of every job. Each push to `main` is its own group, so no run of this workflow cancels another on `main`, and every commit there keeps its own result for an install or a rollback to read. The group is repo-wide, so a run of another workflow that named it could still cancel one: a cancelled run on `main` is re-run before an install or a rollback reads it.

## The lockdown test

`gates/tests/workflow.test.mts` holds the workflow file to an exact allow-list: its jobs, their pinned runners, steps and lines, its triggers and its concurrency group. No other workflow file may define a job or check named `gate`, `gate-macos`, `gate-windows` or `gate-node26`, the last being the same run on Node 26, which is not Test evidence.

## Required on main

- **The ruleset** requires `gate`, `gate-windows` and `pr-title`, with no bypass actor.
- **Rollback:** first the owner removes `gate-windows` from the ruleset's required checks, then the revert merges. In the other order the revert can't merge, since it deletes the job and the required check never reports.

## The push before Test

CI runs only on a pull request or a push to `main`, so the session pushes and opens a draft PR before Test. Before any push others can read, the session reads each commit for a secret or a personal detail ([ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md)). No push waits for the security pair ([ADR 0134](0134-records-are-written-only-when-due-and-the-push-hold-goes.md)).

## Why

- **CI runs `full`, not `fast`,** because `fast` leaves the install tier out, and some install-tier tests run only on Linux, so a local Windows run skips them. With `fast` in CI, no run before a merge reached them. A step for the install tier alone was not taken: the runner has no such tier, and `full` is one step with one result line.
- **Nothing ran the suite on Windows before a merge** except a session on the owner's machine, so every Test, install and merge waited on a local Windows run (#348).
- **The repo is public,** so standard hosted runners cost no minutes. The cost is wall time: a pull request waits for the slowest job.
- **A required Windows check** blocks a change that breaks Windows even when no one ran it locally.

## Known end of life

GitHub retires a Windows image label in time. When `windows-2025` stops reporting, `gate-windows` never reports and blocks every merge. A spec change moves the label. Until then the label stays pinned, so the image a run uses is the one the lockdown test names.

## What was weighed

- **`windows-latest`.** Not taken: it moves without a change here, so a run's image could differ from the one reviewed.
- **Git Bash or PowerShell for the Windows steps.** Taken for now: Git Bash (`shell: bash`), by the owner, who wasn't sure and asked for it to be recorded as a decision. Why: one set of exact lines across the jobs, which the lockdown test checks in each. The alternative is PowerShell, closer to how the owner installs the pact, since a step's shell sets `PATH` and `HOME` around `node`; it would need its own command lines and a second set of lockdown lines. **Revisit** when a Windows failure in CI doesn't reproduce under the owner's PowerShell, or a failure under the owner's PowerShell doesn't reproduce in CI.

## How this was decided

- **2026-10-19** on #348: spec revision 6, with `windows-2025`, pinned; the check required after its first green run on `main`; CI's jobs as the Test evidence; and the push and draft PR before Test. The owner's proceed was relayed by the head chef.
- **2026-10-19** on #351, each relayed by the head chef: `shell: bash` kept, the committed skip list, the exact allow-list, the concurrency wording, the real Claude folder on the dry run, and the reviewed skips of the unreadable-file cases, which the runner's elevated account reads past.
- **2026-11-08** (#474): a read of main's ruleset showed `gate-windows` required, with GitHub Actions as its source. The head chef's session had added it through the API, under the owner's account, on the owner's approval in chat.
- **2026-12-23.** PACT-402: why CI runs `full` moved here from ADR 0081, which is deleted. PACT-403: the page names today's jobs, steps, time limit and required checks. The push no longer waits for the security pair, and the page drops the list of planted bad cases, most of which PACT-114 cut.
- **2026-12-24** on PACT-460, by the owner in chat: the time limits only end a stuck job. A budget of 1.5 times the slowest run had cancelled healthy runs.
- **2026-12-24** on PACT-462: the temp folder moves to the checkout's drive, because `gate-windows` was the slowest job. Splitting its suite over two runners was weighed and is parked, by the lead: a pull request also waits for `gate-macos`, so a split would save little.
