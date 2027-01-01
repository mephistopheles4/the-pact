# With Docker down, no whole suite runs on the machine

PACT-516. The athanor hook ([athanor.md](../athanor.md#the-reminder)) used to let every held call through while Docker didn't answer. It now refuses them and says how to start Docker.

## Decision

- **Docker's state picks the text, not whether a call is held.** A hang past 5 seconds counts as down. With no `docker` program, the text says to install it or untick athanor.
- **While Docker is down, a reason frees one test file and nothing more:** a call that names exactly one existing test file, to a test runner or after a `package.json` script.
- **While Docker is up, every held call is refused, reason or not** (PACT-524). A repo lists a command in its athanor settings because athanor can run it, and the hook can't check a reason. A command that must run on the machine is one the repo doesn't list. A test that only one operating system can show goes to CI.
- **The rule is about a whole suite against one test file, not about Node's runner.** A direct start of a common test runner is held, and so is a `package.json` script that starts one. The list is `RUNNERS` in the hook.
- **A runner started with no file named is a whole suite,** Docker up or down. After a `cd` in the same command it goes ahead, since the hook can't tell where it runs.
- **On Windows the text starts Docker through WMI,** `Win32_Process.Create`, and not with a plain `docker desktop start`. The rules line gives the same commands, because a session that goes straight to athanor never sees the hook's text.

## Why

- **The hook opened when it was needed most.** On 2027-01-01 Docker stopped, a session ran a repo's whole check on the machine, and the owner found out from the load.
- **A reason was no check while Docker was up.** On 2027-01-01 sessions ran about fifty single test files on the machine, each with a reason, and the owner noticed from outside.
- **The way out with Docker down is to start Docker,** so a refusal leaves nobody stuck.
- **A plain start can tie Docker to an app.** Measured on Windows with stand-ins: a program started the plain way, from an app in a job that ends with it, ended with the app; one started through WMI lived on. Whether that is what stopped Docker that day is not proven.

## What it costs

- While Docker is down, a command that must run on the machine waits too, unless it is one test file.
- A machine too busy for Docker to answer in 5 seconds reads as Docker being down, and one test file then goes ahead with a reason.
- Each call is judged alone, so while Docker is down a session can run many files one by one.
- While Docker is up, a fix for a case that only Windows or macOS can show takes a CI round each time, and a run athanor can't finish goes to CI.
- A longer form of a listed command is held too: with `pnpm lint` listed, `pnpm lint --fix` is refused, and a container run doesn't bring its fixes back. Calling the linter itself isn't held. A runner that updates snapshots or opens a window (`-u`, `--ui`, `--headed`) has no such way round: that is for the lead or the owner.
- Docker being down doesn't widen what the hook recognizes: a suite started by `bash -c`, a loop, `xargs` or a runner that isn't listed still goes ahead.
- A script that ignores the file named after it runs everything, and the hook can't tell.
- A call the hook misreads has no reason to fall back on while Docker is up, such as `cd ../other && npm test` where this repo's `test` script is held. The refusal says to start it from the other folder.
- In a repo with no athanor settings nothing is held.
- The start commands for macOS and Linux were not tried.

## Not taken

- **Holding only the athanor commands and `node --test`.** In a repo whose tests run on vitest, `npx vitest run` went ahead with Docker down, and one file after `npm test` was refused even with a reason.
- **Freeing a listed command that doesn't look like a test.** The hook would have to guess from a word such as `test`, and would let through a whole check named otherwise, such as `node scripts/check.mjs`.
- **No test file on the machine with Docker down either.** It would stop all test work where Docker is missing, won't start, or can't be reached from a sandbox.
- **Athanor starting Docker by itself.** It would reopen Docker after someone closed it on purpose, and the refusal is still needed for when the start fails.

## How this was decided

- **2027-01-01.** PACT-516: Docker being down no longer lets a call through.
- **2027-01-01.** PACT-524: with Docker up, a reason no longer frees a held call, since sessions ran about fifty single test files on the machine that way.
