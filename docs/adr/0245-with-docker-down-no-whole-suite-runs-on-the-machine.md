# With Docker down, no whole suite runs on the machine

PACT-516. The athanor hook ([athanor.md](../athanor.md#the-reminder)) used to let every held call through while Docker didn't answer. It now refuses them and says how to start Docker.

## Decision

- **Docker's state picks the text, not whether a call is held.** A hang past 5 seconds counts as down. With no `docker` program, the text says to install it or untick athanor.
- **While Docker is down, a reason frees one test file and nothing more:** a call that names exactly one existing test file, to a test runner or after a `package.json` script.
- **While Docker is up, a reason frees any held call.** The hook holds every command in a repo's athanor settings, and some must run on the machine itself, such as a Windows-only check.
- **The rule is about a whole suite against one test file, not about Node's runner.** A direct start of a common test runner is held, and so is a `package.json` script that starts one. The list is `RUNNERS` in the hook.
- **A runner started with no file named is a whole suite,** Docker up or down. After a `cd` in the same command it goes ahead, since the hook can't tell where it runs.
- **On Windows the text starts Docker through WMI,** `Win32_Process.Create`, and not with a plain `docker desktop start`. The rules line gives the same commands, because a session that goes straight to athanor never sees the hook's text.

## Why

- **The hook opened when it was needed most.** On 2027-01-01 Docker stopped, a session ran a repo's whole check on the machine, and the owner found out from the load.
- **The way out with Docker down is to start Docker,** so a refusal leaves nobody stuck.
- **A plain start can tie Docker to an app.** Measured on Windows with stand-ins: a program started the plain way, from an app in a job that ends with it, ended with the app; one started through WMI lived on. Whether that is what stopped Docker that day is not proven.

## What it costs

- While Docker is down, a command that must run on the machine waits too, unless it is one test file.
- A machine too busy for Docker to answer in 5 seconds reads as Docker being down.
- Docker being down doesn't widen what the hook recognizes: a suite started by `bash -c`, a loop, `xargs` or a runner that isn't listed still goes ahead.
- A script that ignores the file named after it runs everything, and the hook can't tell.
- In a repo with no athanor settings nothing is held.
- The start commands for macOS and Linux were not tried.

## Not taken

- **Holding only the athanor commands and `node --test`.** In a repo whose tests run on vitest, `npx vitest run` went ahead with Docker down, and one file after `npm test` was refused even with a reason.
- **A reason that never frees a whole suite, Docker up or down.** It would block the commands that must run on the machine itself.
- **Athanor starting Docker by itself.** It would reopen Docker after someone closed it on purpose, and the refusal is still needed for when the start fails.
