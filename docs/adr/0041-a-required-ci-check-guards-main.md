# A required CI check guards main

A GitHub Actions workflow, `.github/workflows/gate.yml`, runs the gate on every pull request and every push to `main`. A ruleset requires two of its jobs to pass, so a pull request that fails them can't merge.

- **What it runs.** Three jobs, `gate` on Linux, `gate-macos` and `gate-windows`, each run the install's dry run against an empty temporary home and then the `full` tier. Their steps, and why CI runs `full`, are in [ADR 0095](0095-ci-runs-the-gate-on-windows-too.md) and [ADR 0170](0170-test-evidence-and-installs-rely-on-three-ci-jobs.md). `gate` alone also runs the checks that don't depend on the platform, after the suite: the tables of contents, the site's unit tests, the type check, the Markdown lint and the test-hygiene lint. Two more jobs, `audit` and `gate-node26`, are not required and are not Test evidence.
- **How it is locked down:**
  - a read-only token (`permissions: contents: read`);
  - no secret, no deployment environment, and no `pull_request_target` or `workflow_run`;
  - each action pinned by its full commit SHA, to a release at least 7 days old. The test checks the pin, not its age;
  - the checkout keeps no credentials (`persist-credentials: false`);
  - nothing uploaded or cached.
- **Dependabot** proposes updates to the actions and to the packages in `pact/deps` and `site`, each held back 7 days after its release, but Athanor's own ([ADR 0166](0166-a-pinned-download-waits-before-it-is-taken.md)).
- **The ruleset on `main`:**
  - `gate`, `gate-windows` and `pr-title` are required, with GitHub Actions as their expected source, so a status posted through the API under the same name doesn't count. `pr-title` comes from `pr-title.yml`. `gate-macos` is not required yet;
  - a branch need not be up to date with `main` to merge;
  - changes come by pull request only, with code owner review (`.github/CODEOWNERS` names the owner), no deletion, no force-push and no bypass.
- **Every workflow file is gate code,** and so is `.github/dependabot.yml`: a change to one is read closely. Every workflow file keeps the same lockdown, but for the few that need another permission or a token, each held to an exact list of what it may do. Only `gate.yml` may define a job or check with the name of one of its gate jobs. `gates/tests/workflow.test.mts` holds the folder to all of it.

## Why

- **Nothing but a convention ran the suite before a merge.** A required check doesn't depend on a session remembering.
- **A pull request runs the workflow as the pull request has it.** So the check binds only while the workflow file is unchanged, and a pull request that edits it must be read as a change to the gate.

## Limits

- **The ruleset isn't owner-only against sessions.** A session whose token can manage the repo could edit or disable it. No rule of the pact's asks first; in Claude Code, auto mode's classifier is what stands before such a command ([ADR 0063](0063-the-pact-defers-to-the-harness-for-prompts.md)).
- **`main` can fail after two merges that each passed,** since a branch need not be up to date. The run on `main` shows it.
- **It doesn't stop a local clone on another branch from installing.**

## How this was decided

- **2026-10-09:** #153's spec, S11 and D2, signed off in revision 6. Built in #166 (PR #201). The lead turned on the required check at the owner's word.
- **2026-12-23.** PACT-406 rewrote the page to say what holds. A read of the ruleset that day showed the three required checks, and no rule that a branch be up to date.
- **2026-12-25.** PACT-479: a new release waits 7 days, down from 14, at the owner's word.
- **2026-12-25.** PACT-488: `gate` also runs the site's unit tests, which no CI job ran.
- **2026-12-25.** PACT-489: Dependabot also proposes updates to the site's packages.
