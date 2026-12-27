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

## What you need

- **Docker,** running. With it off, a session runs the tests on the machine and
  says so.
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
| 125 | Athanor couldn't run the tests, or couldn't copy their outputs back | Runs them on the machine, and says so |
| 124 | The run took too long | Runs a smaller part, or raises `timeoutMinutes` in the repo's athanor settings |
| 137 | The run needed more memory than its limit | Runs a smaller part, or raises `memory` there |

A run that was too slow or too big stays in athanor, because repeating it on the
bare machine is the crash this prevents.

## An athanor you already have

The pact calls its own copy by its path. It never looks for yours, changes it or
removes it. The two share one queue, unless yours is much older, so keep it
about as new. `node ~/.pact/tools/athanor.mjs --version` prints the pact's.

## Turning it off

Run `node ~/.pact/tools/athanor.mjs prune --days 1` first: it removes the Docker
images athanor has not used for a day. Then untick it and install. That removes the launcher and the line
in the rules file. It leaves the package in `~/.pact/deps`, which every install
has, `~/.athanor`, any Docker images left, and any other athanor.
