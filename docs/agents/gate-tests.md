# Running and writing the gate's tests

Read this before you pick a tier beyond what `AGENTS.md` gives, wait on CI, change the type check or its baseline, or write, change or cut a gate test. `AGENTS.md`'s "Running the gate's tests" gives the commands, the athanor default and what counts as a pass; this adds the rest.

<!-- toc -->

- [Running the gate's tests](#running-the-gates-tests)
- [Athanor](#athanor)
  - [The hook](#the-hook)
- [The type check](#the-type-check)
- [The Markdown lint](#the-markdown-lint)
- [The test-hygiene lint](#the-test-hygiene-lint)
- [The audit gate](#the-audit-gate)
- [Writing a gate test](#writing-a-gate-test)

<!-- /toc -->

## Running the gate's tests

- **The pact's packages first.** The gate imports packages from `pact/deps`, so the runner refuses until `pact/deps/node_modules` is installed from the lockfile as it stands: run `npm ci --prefix pact/deps --ignore-scripts --no-bin-links` at the repo root once per worktree, and again after the lockfile changes. Athanor's image does this itself, offline, from a cache it fills when it is built ([Athanor](#athanor)).
- **The tiers.** Run them through [`gates/tests/run.mjs`](../../gates/tests/run.mjs), from the repo root, with `NODE_OPTIONS` cleared in the shell first, as for the install script.
  - **`full`** runs every top-level test file, named `.test.mts`; it takes `.test.mjs` too. This is "the full suite". Any other name that looks like a test's, such as `x.test.ts`, refuses the run.
  - **`fast`** runs every test file that doesn't run the install script. The
    runner finds the install tier from each file's imports on every run.
  - **`changed`** runs `fast` plus the tests your change can reach, and
    prints why it picked each file. It's the only tier that reads git.
    - **The changed paths:** what differs from where your branch left
      `--base` (default: the branch `main`), committed, staged or not, plus
      untracked files git doesn't ignore. Add `--base <ref>` when your branch
      starts from somewhere other than `main`. A base that starts with a dash,
      or one that isn't a commit, exits 2.
    - **What they pick:** a changed test runs itself, and a changed helper
      runs every test that imports it. A test that names a changed path runs
      too. A payload path also runs the install smoke file. Any change to the
      gate's code runs `full`, and so do more than 2,000 changed paths.
    - **A path no rule maps** is printed as unmapped. `fast` covers it, plus
      the install smoke file for a payload path.
    - **What an agent-file change picks.** The test helpers are split by
      what they touch, so an agent file picks only the tests that
      read agents: those that import `payload.mts` or read them themselves.
      Of the install files, only the smoke set and those are picked.
    - **Some changes still cost about a full suite.** The pact's rules file,
      `pact/rules.md`, is read by nearly every test. A fixture edit, or a
      deleted or renamed test file, is named by the copy list's entry for the
      tests folder, so every install test runs. So is an edit to
      `gates/tests/run.mjs`, which a comment in the copy list names. For such
      a change, check the pick with `--list` first, and run it once rather
      than after every edit.

  All three cap the run at four test files at once, which keeps it from
  starving other sessions. Never run the suite without the cap.
- **Node.** Run the tests on Node 24.15 or later. The install needs it too. The Linux run in a container is in
  [`gates/tests/fixtures/linux/`](../../gates/tests/fixtures/linux/) and runs
  `full` on Node 24. CI's `gate-node26` runs the dry run and `full` on
  Node 26, on Linux; it is not one of the three jobs Test evidence names.
- **`changed` runs through athanor.** The hook refuses a host run
  while athanor works, because host runs slow the owner's machine and CI's three
  jobs cover all three platforms. Run it as `athanor run changed`
  ([Athanor](#athanor)). When athanor can't run, `fast` with the fallback
  covers building.
- **Test evidence is CI's three jobs passing on the reviewed head:** `gate` on
  Linux, `gate-macos` on macOS and `gate-windows` on Windows, each running
  `full`. CI runs
  only on a pull request or a push to `main`, so the session pushes its branch
  and opens a draft PR before Test. The Test record names each run's commit as
  GitHub shows it, which must be the head it cites. No local `full` at Test is
  kept as evidence, and a `changed` run never is.
- **The macOS smoke step.** `gate-macos` ends by starting the pinned macOS Clef server once with `--version`, through [`.github/scripts/clef-smoke.mts`](../../.github/scripts/clef-smoke.mts). It downloads the real archive with clef's own fetch and loads no model. It runs only when the change touches `pact/tools/clef.mts` or that script, or when the changed files can't be told.
- **Waiting on CI:** find the `gate` run on the commit you pushed, by its full
  hash, with `gh run list --commit <sha>`, then watch it with
  `gh run watch <id> --exit-status --interval 60`, never the default interval.
  With an agent app pinned, run each `gh` command here through the app, as
  [agent apps](agent-apps.md#posting-and-assigning) says. Before
  CI-heavy work, such as repeated CI rounds or several sessions waiting at
  once, run `gh api rate_limit --jq .resources.core`; with `remaining` below
  500, start no watch and no CI-heavy work until its `reset` time.
- **A cancelled run on `main`** is re-run before an install or a rollback
  reads its result, once each cancelled job's cause is known. No run of the
  gate workflow cancels another on `main`, but a run of another workflow
  that named the same concurrency group could; a job also stops at its time
  limit, its `timeout-minutes`. To tell them apart, read each cancelled
  job's annotations
  (`gh api repos/<owner>/<repo>/check-runs/<job-id>/annotations`, the job ids
  from `gh run view <run-id> --json jobs`). A concurrency cancel reads
  "Canceling since a higher priority waiting request for `gate-<sha>`
  exists". Any other cancel of a job that ran its full `timeout-minutes`
  hit its time limit: the job was stuck, since the limit is far above a
  healthy run. Before the re-run, file it on the tracker
  with the run's link, the job, its limit and the last test it printed. A green
  re-run doesn't close that issue; finding what was stuck does.
- **When `gate-windows` fails on code a change doesn't touch, or never
  reports** (a flaky test, an outage, a retired image label), the session
  re-runs it once at most, then stops and brings the owner the choice:
  re-run, move the image label in a spec change, or drop the required check.
- **Test output is posted only from record mode.** `--record <file>` writes
  everything printed, plus the result line, as printed, to a file outside the
  repo. No path or name is replaced or checked for, and a user or host
  name, inside a path or on its own, is not a personal detail for the read
  before posting.
  The record is the whole output, so a post never carries a hand-picked
  excerpt. Two checks stay: a record path inside the
  repo, checked as a real path, exits 2; a record that can't be written exits
  3 with `record refused`. Keep raw reporter output, such as a junit file,
  outside the repo. A `changed` record's `pick:` and `unmapped:` lines name
  your changed and untracked files: if one of them shouldn't be shared, post a
  `fast` or `full` record instead.

## Athanor

[athanor](https://github.com/mephistopheles4/athanor), the owner's Docker
test runner, runs the suite in a fresh Linux container on any
Docker host, Windows included. A run waits for one of athanor's
machine-wide slots (2 by default) before it starts. The slots count athanor
runs only, never a host run of `gates/tests/run.mjs`.

- **Run it** from the repo root: `athanor run` runs the `test` command,
  athanor's default name, which is `full`; `athanor run fast` runs `fast`;
  `athanor run changed` runs `changed`, with its base carried.
  One file or any single command runs too, so iterate there, not on the
  host: `athanor run "--" bash /usr/local/bin/pact-with-deps node --test gates/tests/<file>`, which installs the pact's packages first. PowerShell drops a `--` without its quotes, and Git Bash rewrites that `/usr/local/bin` path unless `MSYS_NO_PATHCONV=1` is set. The repo's [`athanor.json`](../../athanor.json) names the image and the
  commands.
- **It needs athanor 0.2.0 or later,** the first to carry a command's
  `base`, which `changed` needs. An older copy stops with exit 125, saying
  `commands.changed` must be an array of strings or, before `4121c28`, asking for an `athanor` key in
  `package.json`: never add one, and ask the owner to update athanor,
  since an install is the owner's. Run `fast` or `full` on the host when athanor can't run:
  no Docker, or an older copy.
- **It passes when athanor exits 0 and the runner's result line ends in
  `pass`.** athanor prints one line of its own after the runner's result
  line, so the result line is the last but one.
- **The image is the Linux run's** in
  [`gates/tests/fixtures/linux/`](../../gates/tests/fixtures/linux/): Node 24
  pinned by digest, git,
  `secret-tool`, gnome-keyring and dbus, no PowerShell, and a user that isn't
  root. athanor
  replaces its `CMD`, so the Linux run's own way in, which clones a git
  bundle of one commit, is unchanged. `athanor.json`'s `inputs` add `pact/deps`'s
  manifest and lockfile to the build, so a change to either rebuilds the image.
- **What it tests:** the tracked working tree, staged or not, as one
  synthetic commit, so a run can pass on uncommitted work. Only the Linux
  run's bundle tests a real commit.
- **A new file needs `git add` first** (or `athanor run --untracked`).
  athanor leaves untracked files out and says how many it left, so a new ADR
  or test file is missing from the run.
- **The changed tier in athanor:** the `changed` command carries
  `origin/main` as its base, so the container holds the history from the
  merge base onward, and the runner diffs the snapshot against
  `origin/main`. `athanor run changed "--" --list` lists the pick. For another
  base, name it to both: `athanor run changed --base <ref> "--" --base <ref>`
  (the runner takes the last `--base`). athanor never fetches, so a stale
  `origin/main` picks more tests, never fewer; athanor refuses a shallow or
  partial clone. Untracked files count only with `--untracked`.
- **Never Test evidence.** Nothing comes back but the output and the exit
  code: no record file. So a run is never Test evidence, which stays CI's three
  jobs, and nothing from it is posted.
- **Not the container for outsiders' code.** athanor ships the working tree,
  not a clone checked against a PR's head commit, so it is not the container
  [the one exception](issue-tracker.md#whose-text-counts) for running a PR's
  code calls for. All five of that exception's conditions still hold.
- **Limits:** 4 CPUs, to match the runner's cap of four test files, 4 GB of
  memory and 10 minutes. `full` takes under a minute. A run past
  the limit ends with 137 (memory) or 124 (time).

### The hook

A PreToolUse hook holds sessions to athanor. `.claude/settings.json` runs
[`.claude/hooks/athanor-guard.mjs`](../../.claude/hooks/athanor-guard.mjs)
before every Bash and PowerShell call in Claude Code, and `.agents/hooks.json`
runs it before every `run_command`, `manage_task` `send_input`, and
`send_command_input` call in Antigravity, each with a 15 s timeout.

- **What it refuses:** a host `fast`, `full` or `changed` run of the runner, and
  a direct `node --test` that names `gates/tests` (a file, a glob or the folder),
  bare or behind `env`, `mise x|exec --` or `npx`. Its refusal is fixed text that
  names `athanor run fast`, `athanor run`, `athanor run changed` and the fallback. Commands it doesn't
  match pass silently: it is a nudge, not a control.
- **How it reads a call.** In Antigravity, `run_command` is read as PowerShell on Windows and as Bash elsewhere. Text typed into a running program is read both ways, since its shell isn't known, and is refused if either reading matches.
- **What it passes, silently:** `--list`, which runs nothing; a `fast` or
  `full` run with `--host-fallback=<reason>` (`changed` has no fallback: the
  runner rejects the flag there), and a `node --test` run with it as a word
  after the files; any `athanor run`, one file included; every other
  command; non-typing `manage_task` actions (`list`, `status`, `kill`); and
  everything while athanor is missing, a shim dangles, or the probe fails or
  hangs. A bare `node --test` is out of its reach, as it is out of the runner's
  cap, and so is a run wrapped in `bash -c`, `pwsh -Command`, `nohup` or
  `exec`, a script run directly without `--test`, or started from inside
  `gates/tests/`.
- **The fallback:** `--host-fallback='<reason>'`, in the `=` form only, on
  `fast` and `full`. Use it when athanor can't run: no Docker, a copy older than
  0.2.0, or a run that ends 124, 125 or 137. The probe can't tell those from a working athanor,
  since it checks only that `athanor --version` answers. Quote the reason, in either shell:
  unquoted, PowerShell splits it into separate arguments and the runner
  refuses them. Give a short reason in your own plain words: at most 80
  letters, digits, spaces and `. , ; : ( ) -`, no word over 24, so no path,
  token or pasted error text; anything else exits 2, echoing none of it, and
  so does an unquoted reason split into more arguments, with a word to quote
  it. Say in your report that you used the fallback. The runner prints
  `host fallback: <reason>` as given, before the run, and `--record` keeps
  it. An empty reason, the space form, or the flag on `changed` exits 2 too.
- **Where it runs:** on the host, in Claude Code and Antigravity; in WSL where
  athanor answers there; and silently in cloud sessions and CI, which have no
  athanor (cloud sessions load `.claude/` only). Codex discovers workspace
  hooks from `.codex/hooks.json` in trusted projects (requiring manual `/hooks`
  trust per hook hash), not `.agents/hooks.json`, so `.agents/hooks.json`
  covers Antigravity only. It adds a Node start to every guarded call, about a
  tenth of a second on the Windows host.
- **It is a nudge, not a control.** It makes a skip visible; it fails open on
  any error (`||exit 0` in `.agents/hooks.json` covers missing `node` or
  failing `NODE_OPTIONS` before JavaScript starts), gives no explicit allow, so
  your permission rules still apply, and reads the command as data.
- **It is code that runs on load.** A checkout, pull, merge or rebase that
  changes `.claude/hooks/`, `.claude/settings.json`, or `.agents/` takes effect
  on the next guarded call of every session open in that folder, before the
  permission check. So every change to `.agents/`, `.claude/settings.json`, or
  `.claude/hooks/` is read closely.
- **Why the command in `.agents/hooks.json` looks as it does.** JSON can't hold a comment, so the reason is here. Antigravity runs the command under `cmd /c` on Windows, from `.agents/`, and elsewhere perhaps under `sh -c` from the repo root. So the command finds the script from wherever it starts, and its `-e` text holds no whitespace and no `$`, backtick, backslash, `%`, `!`, `<` or `|`, which one of those shells could change. Keep both when you edit it, and change the copy in [`athanor-guard.test.mts`](../../gates/tests/athanor-guard.test.mts) too.
- **Keys stay out.** `.gitignore` ignores every `settings.json` and
  `settings.local.json` but `.claude/settings.json` (held to `hooks` alone by a
  gate test), and every `hooks.json` and `hooks.local.json` but
  `.agents/hooks.json` (held to `athanor-guard` -> `PreToolUse` alone, with
  `.agents/` held to `hooks.json` alone). Settings you save from Claude Code
  for this repo go to local scope, `.claude/settings.local.json`, which stays
  ignored, never to project scope.
- **Rolling it back:** revert its commit; open Claude Code sessions pick the
  change up on their next shell call, and restart any open Antigravity session
  that caches `.agents/hooks.json` across turns. The flag is the way through
  meanwhile.

## The type check

`gates/typecheck/check.mts` runs TypeScript over the repo's scripts as they are, from the root `tsconfig.json` and, for Scriptorium's page script, `gates/typecheck/tsconfig.page.json`, and compares its complaints with `gates/typecheck/baseline.json`, which holds how many each file has of each error code. The baseline is empty, `{}`, so any complaint fails the check. It writes nothing, and no script is built.

- **Two runs.** The root `tsconfig.json` has Node's types. Scriptorium's page script, `builder/scriptorium.mjs`, needs the browser's too, so `gates/typecheck/tsconfig.page.json` checks it alone with both, and the check counts only that file's complaints from the second run. The Node scripts never see `document` or `window`.

- **Run it** from the repo root, on the host. athanor 0.6.0 or later runs it too, both lines joined with `&&` in one `athanor run "--" sh -c '<lines>'`:

  ```sh
  npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund
  node gates/typecheck/check.mts
  ```

  The first line is needed once in a worktree, and fetches the packages of all three checks, listed in `gates/package.json`. It passes when it exits 0 and its last line is `typecheck: pass`.
- **A complaint:** fix it, with a JSDoc type where TypeScript can't tell, or a cast, `/** @type {T} */ (value)`, where it reads a value wrongly. It prints every complaint of that kind in the file. Raising a count by hand, `@ts-ignore` and `@ts-nocheck` loosen the check: name each in the pull request, with why.
- **The page script's types** that name another module, as `import('./build.mts')`, go above its `'use strict'` line: the build starts the page there, and the page's content policy refuses `import(` anywhere in it.
- **Tests:** one in TypeScript (`.mts`) is checked like any script, and one still in `.mjs` is not. No list leaves a file out, so a complaint in a new test fails the check.
- **What it doesn't see:** a file in `gates/tests/` still in `.mjs`, `site/`, an ordinary argument left out of a call, a property read from a value whose type TypeScript can't tell, a property read with square brackets, and a decorator, which Node refuses. A parameter with no type written is not a complaint.
- **A new TypeScript or Node types version** is a pull request of its own, with every version it changes in the lock file at least 7 days old: change both pins by hand, run `npm install --prefix gates --ignore-scripts --no-bin-links`, and fix every complaint the new version brings in the same pull request, so the baseline stays empty. `dependabot.yml`'s npm entries cover `pact/deps` and `site`, not `gates/package.json`. If GitHub opens a security update for `gates/package.json` anyway, handle it the same way. `npm audit signatures --prefix gates` checks the packages against npm's signatures.
- **`main` can fail after two merges that each passed,** since a branch need not be up to date to merge. Run the check on `main`, then fix the new complaint in a pull request.
- **npm's registry down** fails CI's `gate` job: run it again later.
- **The cleaner** keeps a worktree that holds ignored files when run with `--recoverable`: delete `gates/node_modules/` and `pact/deps/node_modules/` first.

## The Markdown lint

CI's `gate` job runs `docs/toc.mjs --check` after the suite, then the site's unit tests ([how to run them](../../site/README.md)), then fetches the packages of the three checks, then runs the type check, then [`gates/mdlint/check.mts`](../../gates/mdlint/check.mts). One fetch serves all three, so a bad release of one tool can fake the other two's results as well, but not the suite's ([ADR 0229](../adr/0229-gates-holds-the-gate-and-the-three-checks.md)). The lint holds every `.md` file git doesn't ignore (in CI, the tracked ones) to the allowlist in [`.markdownlint-cli2.jsonc`](../../.markdownlint-cli2.jsonc). Every default rule is off and ten named rules are on, each with its measured count and reason beside it. It never fixes a file. A `.markdownlint*` file in a subfolder or a `markdownlint-disable` comment can still turn a rule off in its folder or file: read either one closely in review.

- **Run it** from the repo root, on the host, as with the type check:

  ```sh
  npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund
  node gates/mdlint/check.mts
  node docs/toc.mjs --check
  ```

  The first line is the same fetch as the type check's: skip it if you have run it in this worktree. The lint passes when it exits 0 and its last line is `mdlint: pass`.
- **A finding:** fix it by hand. A placeholder such as `<n>` outside a code span is swallowed by GitHub as a tag, so put it in backticks. No fix script ships, and none runs in CI.
- **The canary.** Each run first lints `gates/mdlint/canary/` and refuses unless MD056 and MD051 are caught there, the defaults stay off, and no file changes. A refusal there after a package bump means a rule changed: read the changelog.
- **Changing the rule set** is a measurement first: count the rule's findings on the tree, then turn it on with its count and reason, and change `RULES` and `ALLOWLIST` in `gates/mdlint/check.mts` to match. The check refuses a config that differs from `RULES` in any key or option, long rule names and tags included.
- **A new linter version** is a pull request of its own, as for the type checker: change the pin by hand, run `npm install --prefix gates --ignore-scripts --no-bin-links --before <date 7 days ago>` so every version in the lock is at least 7 days old, and fix what the new version reports. `dependabot.yml` doesn't cover `gates/package.json`.

## The test-hygiene lint

CI's `gate` job runs [`gates/testlint/check.mts`](../../gates/testlint/check.mts) after the Markdown lint. It runs [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) over every script in `gates/tests/`, and never fixes a file. The rules are ESLint's own `no-restricted-globals`, `no-restricted-imports`, `no-restricted-properties` and `no-restricted-syntax`, from the `oxlint-plugin-eslint` package. [`gates/testlint/oxlint.config.mts`](../../gates/testlint/oxlint.config.mts) sets them. `gates/tests/wait.mts` may name a timer, and `gates/tests/source-pins.test.mts` may read shipped code.

- **Run it** in CI, or through athanor 0.6.0 or later, both lines joined with `&&` in one `athanor run "--" sh -c '<lines>'`. On the host, only with the lead's yes:

  ```sh
  npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund
  node gates/testlint/check.mts
  ```

  The first line is the same fetch as the type check's: skip it if you have run it in this worktree. The lint passes when it exits 0 and its last line is `testlint: pass`.
- **No comment lifts a rule.** Oxlint obeys an `oxlint-disable` comment and has no setting against it. So the check itself refuses any line that holds `oxlint-disable`, `eslint-disable` or their `-enable` forms, and any block comment that sets ESLint. A string with those words is refused too: split it. An `oxlint-suppressions.json` at the repo root, which Oxlint would obey, stops the check.
- **Types hide nothing.** To a selector a cast is a node of its own, so `(globalThis as any).setTimeout` is no member of `globalThis`. The config's `at` and `down` look through up to two casts. Use them in a new selector, and plant its cast case in the canary.
- **The canary.** The same run reads `gates/testlint/canary/`. The check refuses unless every rule catches its planted case, as it stands in `bad.test.mts` and behind a type in `cast.mts`. The clean cases, the shared wait and the pins file must report nothing.
- **What it doesn't see:** a watched name more than two casts deep, shipped code read into a name and matched later, a path to shipped code kept in a name before it is read, a timer reached through a name put together at run time, a short time handed to the product as a setting that the test must then beat (hand it the test's own clock, or a limit that only ends a hang), and whether each pin has its `// Pin:` reason. Review reads for these.
- **A new Oxlint version** is a pull request of its own, as for the Markdown linter. `oxlint` and `oxlint-plugin-eslint` move together, pinned to one exact version, since Oxlint's JavaScript plugins are in alpha. Change both pins by hand, then run `npm install --prefix gates --ignore-scripts --no-bin-links --before <date 7 days ago>`.

## The audit gate

CI's `audit` job runs [`gates/audit.mts`](../../gates/audit.mts): `npm audit` over every lockfile the repo tracks (`pact/deps`, `gates`, `site`), reading the lockfiles alone, and fails on any advisory rated high or critical. A test holds its list to git's tracked lockfiles. Its result can change with no change to the code: an advisory published today turns yesterday's green commit red.

- **Fix it by updating the package** in the lockfile that holds it, or by an `overrides` entry, as `site/package.json` does for `css-what`.
- **The one home for an exception** is [`pact/deps/audit-ignore.json`](../../pact/deps/audit-ignore.json): `{ "ghsa", "reason", "added", "expires" }`, with dates as `YYYY-MM-DD` and `expires` at most 30 days after `added`. An expired exception, or one no advisory matches any more, fails the job. An exception is the owner's decision.
- **It also runs once a week on `main`,** and by hand, as [`audit-weekly.yml`](../../.github/workflows/audit-weekly.yml). When that run ends as anything but a success, it opens a GitHub issue assigned to the owner that links the run and names no package or advisory, unless one it opened is still open. Close the issue once the audit passes, or a later failure opens none.
- **Run it** with `node gates/audit.mts`; it ends with `RESULT: pass` or `RESULT: fail`.

## Writing a gate test

- **A bad case for a gate module is a row.** A set of rows has a base input
  that passes; a row is one plant on the base and the exact rule ids it must
  fail with, written as `{ id, plant, fails, says?, why }` and nothing else:
  at least one rule id in `fails`, a `why` for the reader, and its id as a
  string literal, so a search for a failing test's name finds its row. Run the
  rows with a plain loop over node's `test()`, with one test of the base
  before them and one after, every test's name starting with the set's name:

  ```js
  {
    const base = () => ({ '.pact/config.json': '{"schema": 1}' });
    const run = (tree, t) => moduleResult(/* the module's exit code and output */);
    const rows = [{ id: 'unknown-mark', plant: tree => ({ ...tree, '.pact/config.json': '...' }), fails: ['edit-mark'], why: 'a mark the source lacks' }];
    test('<name>: base passes', async t => assertPasses(await run(base(), t)));
    for (const r of rows) test(`<name>: ${r.id}`, async t => assertFails(await run(r.plant(base()), t), r.fails, r.says));
    test('<name>: base passes after the rows', async t => assertPasses(await run(base(), t)));
  }
  ```

  `assertPasses`, `assertFails` and `moduleResult` are in `text.mts`.
  `run` returns `{ code, fails, last, out }`, which `moduleResult` builds
  from an exit code and the output. `base()` builds a new input on every
  call, since nothing copies it before a plant. For an assertion every row
  shares, such as "a refusal writes no file", define `everyRow(res, t)` in
  the block and await it after `assertFails`. The base passing, and each row
  differing from it only by its plant, proves a row fails because of its
  plant; the base after the rows catches a row that leaked state into the
  process. Keep the loop at the file's top level, never in a branch or a
  function, where it may run nothing; the bare `{ }` block only gives each
  set of rows its own `base`, `run` and `rows`. No guard checks the loop
  or the row shape: the review reads each new loop and row.
- **How a case runs the module.** In-process, through its core: call
  `runCore` from [`gates/tests/gate-run.mts`](../../gates/tests/gate-run.mts), or
  `renderStage` and `runSeamA`, which use it. Keep a case a child run when it
  varies the environment, plants a copy of the module, or runs under a test
  preload. A test file or helper never imports a fault fixture, the contained
  driver, or any other code under `gates/tests/fixtures/`;
  hand a fixture to a child as its `--import` or main script.
- **A case runs the install** only when the install script itself decides it,
  or for a happy path.
- **Each test file holds one layer:** install cases, or cases that never
  install. A test that only reads the script's code belongs in a file that
  never installs, and imports the module that holds the decision, or all of them as `core`
  from `gates/tests/install-modules.mts`, or reads the file.
- **Share the install where a test only reads it.** The harness's
  `sharedRepo()` is the file's one unmodified repo, and `sharedInstall()` its
  one passing apply of that repo into an empty home, `{ repo, home, r }`, each
  made on first use. A test that only reads them, or dry-runs on them, takes
  them; a test that changes the repo or the home, or installs with options,
  makes its own with `makeRepo` and `home`. A home can't be copied: the
  installed `settings.json` holds the home's own path.
- **Import helpers by what they touch,** and take only what the
  test uses. `text.mts` touches nothing; `tree.mts` touches the files a test
  names; `gate-files.mts` reads the gate's own files; `payload.mts` reads the
  payload, agents included; `gate-run.mts` runs gate modules; and
  `install-harness.mts` runs the install. A test that imports `payload.mts`
  is picked for every agent-file change, so import it only to read the
  payload. A helper touches no file and starts no process when imported.
- **Wait for the event, not for a time.** A test that sleeps, times a step,
  or races a deadline of its own passes or fails by how busy the runner is.
  The general lessons, with the failures behind them, are the pact's test
  reference, [`pact/references/tests.md`](../../pact/references/tests.md)
  (`~/.pact/references/tests.md` once installed); this section keeps this
  repo's own specifics.
  Name a timer only in `gates/tests/wait.mts`; its `until(check, what)` takes no
  time from the caller, and that wait's one deadline, `HANG_MS`, only ends a hang.
  [The test-hygiene lint](#the-test-hygiene-lint) refuses a timer, a
  stopwatch, a clock compared, a spawn or test timeout under 60 s, a local copy
  of `until`, `untilEnded` or `comes`, or shipped code read as text and
  matched where it is read, anywhere else. A copy that must agree with its source goes in
  `gates/tests/source-pins.test.mts`, with a `// Pin:` reason the owner
  approves; review holds each pin to its reason. The lint does not read
  program text a test writes for a child process.
  Instead of a time, in this order:
  1. Wait for what you check, with `until`.
  2. For "nothing more comes": make something later happen on the same path,
     and see it arrive with nothing before it.
  3. For "it does not wait": hold the slow part back, and check the answer
     comes first.
  4. For the product's own times: a mocked clock, `t.mock.timers` with
     `setTimeout` and `Date` both, enabled before the code under test takes
     its timers, and moved on by the test.
  5. For a product limit on something that never comes: hand the product a
     shorter limit through its own setting, and wait for its refusal.
  6. For "it is fast": count the work (entries read, calls, parses), not the
     time.
  7. If none of these fits: name the test to the owner, with what you tried.

  A test checks what the code does, never how its source is worded: it does
  not read shipped code as text to match it.
- **A test that skips on Windows or macOS** goes, by file and name, into `gates/tests/windows-skips.txt` or `gates/tests/macos-skips.txt`. The job fails on a skip its list lacks, and on a listed skip that ran.
- **Cutting an install case.** Cut an end-to-end install case only when an
  in-process row already checks its decision, and name that row on the issue.
  Keep at least one end-to-end case that drives each of the
  install runner's checks (in `gates/install-run.mts`) to refuse.
- **A test names what it backs.** The rules in this bullet and the three below
  apply to a test a change adds or edits; they are not a sweep of
  the tests already there. Each such test names one of:
  - a claim of the issue it was built for, as `#<issue> C<n>`;
  - an invariant already written down: a gate rule id (a row's rule ids
    count), an ADR by number (`ADR 0047`), a threat-model class (`Review rests on rules`), or a
    rule of this repo by its section heading (`Writing a gate test`), whether
    the heading sits in `AGENTS.md` or in a doc under `docs/agents/`.

  Put the name in a comment on the line above the `test(...)` call, or once in
  the file header when every test in the file backs the same thing. A test
  that names nothing gets a one-line stated reason, or it is cut before Test.
  A backing comment never writes a file path or a script name. The test runner
  matches a changed path against each test file's text, comments included,
  so a path in a comment changes what runs. Quick work has no numbered claims
  while its tests are written first: such a test names the done-criterion in
  words, and the comment is not updated when Test numbers the claims.
- **Test what fails silently.** Outside the gate's checks, a path that already
  fails loudly, with an error the owner sees and can recover from, needs no
  test of its own. A gate check's bad case is not covered by this: a refusal
  test catches the check itself vanishing, and a vanished check passes
  everything in silence. The rule in ["Reviewing a change here"](../../AGENTS.md#reviewing-a-change-here) in
  `AGENTS.md`, that each family of checks a change adds or tightens needs one
  bad case it is seen to catch, stands unchanged.
- **Minus-one.** A test whose caught broken versions another test already
  catches, on the same function and the same class of input, is a cut
  candidate. Cut one only in a file the change is already editing. List each
  cut, with the test that covers it, in an issue comment and in the PR body,
  and hand that list to `integrity-lens` at Test with the tests it cites. It
  probes each cover and notes the cut as covered, or reports that the cover
  does not catch. The repo has no mutation tool, so this is judged by
  reading.
- **Size the suite to review cost.** Every test is something the owner has to
  trust and maintain. The PR body carries one line, `Tests: +<added> −<cut>`,
  counting each `test(...)` that runs, as its second line, straight
  after the close-out checkbox line. A change adds no test beyond what its
  claims and the invariants it names need.
- **What is never a cut candidate.** The two bullets on silent failures and
  on minus-one never reach these:
  - an install case: ADR 0047 and "Cutting an install case" govern those cuts;
  - a test that guards the settings guard.

  When it is unclear whether a test falls under this list, it does. A cut
  finding from `integrity-lens` on a test in this list is dismissed, naming
  this list as the reason.
