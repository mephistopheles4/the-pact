# Athanor

[Athanor](https://github.com/mephistopheles4/athanor) runs a repo's tests in
Docker, a few at a time on the whole machine, so sessions side by side don't
crash it. It gives you control over test runs. It is not protection:

- A repo's athanor settings can give its container anything `docker run` can,
  such as folders of this machine, environment values, open ports and full
  rights over the machine.
- The container has the network. It always gets the repo's tracked files, your
  unfinished edits included, and the proxy settings of your Docker client.
  `serve` gives it the whole folder, ignored files too.
- On Windows, a user on your network may be able to read what a run or server
  reports, such as the repo folder's name and the start time.

Athanor's guide has the rest:
[What athanor doesn't protect you from](https://github.com/mephistopheles4/athanor#what-athanor-doesnt-protect-you-from).

It is a pact tool, off by default. Turn it on by ticking it under Pact tools in
Scriptorium, or by listing `athanor` in the `tools` key of
`~/.pact/config.json`, then [install](install.md).

<!-- toc -->

- [What you need](#what-you-need)
- [Use](#use)
- [The reminder](#the-reminder)
- [An athanor you already have](#an-athanor-you-already-have)
- [Turning it off](#turning-it-off)

<!-- /toc -->

## What you need

- **Docker,** running. With it off, a session is told how to start it, and runs at most
  one test file on the machine.
- **Athanor set up in the repo,** once per repo: an `athanor.json` at its root,
  or an `athanor` key in its `package.json`. Athanor's own guide says how:
  [Set up a repo](https://github.com/mephistopheles4/athanor#set-up-a-repo).
  In a repo without it, tests run as that repo says.

## Use

```text
node ~/.pact/tools/athanor.mjs run <command>
node ~/.pact/tools/athanor.mjs status
```

`<command>` is a name from the repo's athanor settings. In PowerShell, write the
path as `"$HOME/.pact/tools/athanor.mjs"`. Every other athanor command works the
same way, and the output and exit codes are athanor's own:

| Exit code | What it means | What a session does |
| --- | --- | --- |
| 125 | Athanor couldn't run the tests, or couldn't copy their outputs back | Does what athanor's message says |
| 124 | The run took too long | Runs a smaller part, or raises `timeoutMinutes` in the repo's athanor settings |
| 137 | The run needed more memory than its limit | Runs a smaller part, or raises `memory` there |

A run that was too slow or too big stays in athanor, because repeating it on the
bare machine is the crash this prevents.

## The reminder

A session can still forget. While the tool is on, a hook reads each shell call
before it runs, in Claude Code, Codex and Antigravity. **It holds calls only in a repo
with athanor settings.** In any other repo it says nothing, and tests run on the
machine as before, whether Docker is up or not. Where athanor is set up, it refuses
these, and says how to run them through athanor:

- **One of the repo's athanor commands.** When one is an `sh -c`, that means each step
  in it that runs a script, and the last step unless it is a helper such as `echo`.
- **A test runner started straight:** `node --test`, vitest, jest, mocha,
  `playwright test`, pytest, `bun test` or `deno test`, also through npx, `npm exec`,
  pnpm, yarn, bunx, `bun x`, `uv run` or `python -m`.
- **A `package.json` script that is or starts one of those,** called as `npm test`,
  `npm run <script>`, or through pnpm, yarn or `bun run`. It reads the nearest
  `package.json`.

It says nothing about any other call, or one that only prints, such as
`vitest --version`.

**One test file** is a call that names exactly one test file that exists, to a runner or
after a script: `npx vitest run src/a.test.ts`, `npm test -- src/a.test.ts`. Outside
`node --test`, its path must hold `test` or `spec`. Several
files, a folder, a glob, or a name filter with no file count as a whole suite. So does a
file right after an option the hook doesn't know, as in `--skip src/a.test.ts`, which may
run everything else: put the file first.

- **Docker answering:** it refuses, and a reason after the command changes nothing. A repo
  lists a command in its athanor settings because athanor can run it, so leave out one that
  must run on the machine. A test that only one operating system can show goes to CI. Where
  the repo has no CI for it, run it in your own terminal: the hook only reads a session's calls.
- **Docker off, hanging or not installed:** it still refuses, and says how to start
  or install Docker. A session that can't tells its lead or you, and leaves whole
  suites to CI. One test file goes ahead with
  ` # host-fallback: <why>` at the end of the command; any reason will do. Nothing else does
  until Docker is back. Each call is judged alone, so a session can still run many files one
  by one, and a machine too busy for Docker to answer in 5 seconds counts as Docker off.
- **How it says to start Docker:** on Windows, through Windows' own process service
  (WMI), because a plain `docker desktop start` can tie Docker to the app that ran it,
  and then Docker ends with that app. On macOS, `open -a Docker`. On Linux, `systemctl`.
- **Anything wrong with the hook or the settings, or no athanor package:** it
  says nothing, and the call goes ahead.
- **It doesn't look inside script files,** or follow a `package.json` script that
  calls another. A test run started that way or by `bash -c` goes ahead.
- **It matches a command as the settings write it,** arguments included. The same
  script with fewer or other arguments goes ahead. One with more is held: with `pnpm lint` in
  the settings, so is `pnpm lint --fix`, whose fixes a container run doesn't bring back. Call
  the linter itself for those. A test run that updates snapshots or opens a window is
  refused too, and is yours to run.
- **A flag that names another package,** such as `npm test -w web`, lets a package
  script go ahead. A runner started straight is held with or without one.
- **It doesn't see a run started by a loop, `xargs` or `find -exec`,** behind a
  wrapper such as `cross-env` or `c8`, or by a test runner that isn't in the list above, unless it is one of the repo's athanor commands.
- **It trusts a script to pass a file on.** After `npm test -- <file>`, a script that
  ignores the name runs everything.
- **It doesn't follow a `cd`.** It reads the settings of the repo the call starts
  in, so `cd ../other-repo && node scripts/check.mjs` goes ahead, unless this
  repo has the same command. After a `cd` in the same command, a test runner also
  goes ahead when it names nothing, or a file as seen from the new folder.
- **Codex** runs it only after you trust `pact-athanor` in `/hooks`.

It adds one start of Node to each shell call, about a tenth of a second on
Windows.

## An athanor you already have

The pact calls its own copy by its path. It never looks for yours, changes it or
removes it. The two share one queue, unless yours is much older, so keep it
about as new. `node ~/.pact/tools/athanor.mjs --version` prints the pact's.

## Turning it off

Run `node ~/.pact/tools/athanor.mjs prune --days 1` first: it removes the Docker
images athanor has not used for a day. Then untick it and install. That removes the launcher, the hook and
the line in the rules file. It leaves the package in `~/.pact/deps`, which every install
has, `~/.athanor`, any Docker images left, and any other athanor.
