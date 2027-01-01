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
before it runs, in Claude Code, Codex and Antigravity. In a repo with athanor
set up, it refuses a call that starts one of the repo's athanor commands, or
`node --test` on files of the repo or with nothing named, and says how to run it through athanor. When one
of those commands is an `sh -c`, that means each step in it that runs a script,
and the last step unless it is a helper such as `echo`. It holds `npm test`,
`npm run <script>` and the same calls through pnpm, yarn and `bun run` too, when a
step of that script in the nearest `package.json` starts one of those commands.
It says nothing about any other call.

- **Docker off, hanging or not installed:** it still refuses, and says how to start
  or install Docker. A session that can't tells its lead or you, and leaves whole
  suites to CI. One test file, a single `node --test <file>`, goes ahead with a
  reason, as below. Nothing else does until Docker is back.
- **How it says to start Docker:** on Windows, through Windows' own process service
  (WMI), because a plain `docker desktop start` can tie Docker to the app that ran it,
  and then Docker ends with that app. On macOS, `open -a Docker`. On Linux, `systemctl`.
- **Not a test run, or something athanor's Linux container can't do:** with Docker
  up, the session adds ` # host-fallback: <why>` to the end of the command, and it
  goes ahead. Any reason will do.
- **Anything wrong with the hook or the settings, or no athanor package:** it
  says nothing, and the call goes ahead.
- **It doesn't look inside script files,** or follow a `package.json` script that
  calls another. A test run started that way or by `bash -c` goes ahead, and so
  does `node --test` on a file named from a folder the same command changed to.
- **It matches a command as the settings write it,** arguments included. The same
  script with fewer or other arguments goes ahead.
- **A flag that names another package,** such as `npm test -w web`, lets the call
  go ahead.
- **It doesn't see a run started by a loop, `xargs` or `find -exec`.**
- **After a `cd` in the same command,** a `node --test` that names nothing goes ahead,
  since the hook can't tell where it runs.
- **It doesn't follow a `cd`.** It reads the settings of the repo the call starts
  in, so `cd ../other-repo && node scripts/check.mjs` goes ahead, unless this
  repo has the same command.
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
