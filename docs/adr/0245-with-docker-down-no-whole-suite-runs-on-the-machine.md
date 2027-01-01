# With Docker down, no whole suite runs on the machine

PACT-516. The athanor hook ([athanor.md](../athanor.md#the-reminder)) used to let every held call through while Docker didn't answer. It now refuses them and says how to start Docker.

## Decision

- **Docker's state picks the text, not whether a call is held.** A hang past 5 seconds counts as down. With no `docker` program, the text says to install it or untick athanor.
- **While Docker is down, a reason frees one test file and nothing more:** a call holding exactly one `node --test` that names one file.
- **While Docker is up, a reason frees any held call.** The hook holds every command in a repo's athanor settings, and some must run on the machine itself, such as a Windows-only check.
- **A `node --test` that names nothing is held too, as a whole suite,** Docker up or down. At a repo's root it runs every test. After a `cd` in the same command it goes ahead, since the hook can't tell where it runs.
- **On Windows the text starts Docker through WMI,** `Win32_Process.Create`, and not with a plain `docker desktop start`. The rules line gives the same commands, because a session that goes straight to athanor never sees the hook's text.

## Why

- **The hook opened when it was needed most.** On 2027-01-01 Docker stopped, a session ran a repo's whole check on the machine, and the owner found out from the load.
- **The way out with Docker down is to start Docker,** so a refusal leaves nobody stuck.
- **A plain start can tie Docker to an app.** Measured on Windows with stand-ins: a program started the plain way, from an app in a job that ends with it, ended with the app; one started through WMI lived on. Whether that is what stopped Docker that day is not proven.

## What it costs

- While Docker is down, a command that must run on the machine waits too, unless it is one test file.
- A machine too busy for Docker to answer in 5 seconds reads as Docker being down.
- Docker being down doesn't widen what the hook recognizes: a suite started by `bash -c`, a loop or `xargs` still goes ahead.
- The start commands for macOS and Linux were not tried.

## Not taken

- **A reason that never frees a whole suite, Docker up or down.** It would block the commands that must run on the machine itself.
- **Athanor starting Docker by itself.** It would reopen Docker after someone closed it on purpose, and the refusal is still needed for when the start fails.
