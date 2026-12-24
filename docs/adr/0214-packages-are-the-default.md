# Packages are the default

PACT-299. It also drops the reason ADR 0122 gave against a markdown parser, "the poster has no dependencies"; [ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md) replaced the rest of that page.

## Decision

- **A maintained package or a standard tool comes before new hand-written code.** That covers parsers, validators, argument readers, directory walks, file locks, diffs, process spawning and clients. New code that a known package already covers names, in its pull request, the requirement no package meets.
- **These are not reasons against a package:** being the first dependency, "safety" with no named attack, and star counts, which are not evidence either way.
- **Where packages go.** The pact's packages go in `pact/deps`: locked by its `package-lock.json` (sha512, from npm's registry), installed with `npm ci --ignore-scripts`, and audited at `high` in CI (PACT-290). The packages of CI's three checks go in `gates/package.json`, with one lock file ([ADR 0229](0229-gates-holds-the-gate-and-the-three-checks.md)). They are fetched after the suite, so the packages are not on disk while the dry run and the suite run. Each new one widens the threat model, which the owner takes. `docs/toc/toc.mjs`, which other repos copy, has its own list beside it, holding only what it loads, on the same terms as `pact/deps`.
- **The root `package.json` stays free of dependencies.** It is what `npx` fetches, and `npx` installs a package's dependencies without its lockfile (npm honours only `npm-shrinkwrap.json`) and runs their scripts. `gates/tests/package.test.mjs` holds this.
- **The bootstrap imports only `node:` built-ins.** `bin/pact.mjs` and `gates/install.mjs` run before anything is installed ([ADR 0039](0039-the-install-is-a-node-bootstrap-and-a-staged-runner.md)).
- **File headers stop saying "node: built-ins only" or "zero dependencies"** unless the line records a requirement, as the bootstrap's does. The line was copied from file to file, and a session read it as a rule.

## Why

The owner, 2026-12-18 (PACT-288, PACT-290): dependencies are welcome, and "first dependency" and "safety" are not reasons. No rule or ADR ever said the pact takes no packages. The habit came from the header line and from ADR 0122's reasoning, and each new session read them and wrote the next hand-rolled parser.

## What it costs

- **More of what the threat model's `What you install and CI run` accepts:** packages from npm's registry, held by the lock, `--ignore-scripts` and the audit.
- **The install has to carry `pact/deps`** to every harness and OS. PACT-290 settles how.

## How this was decided

- **2026-12-23.** PACT-401: the place of the checks' packages is written as PACT-395 left it.
- **2026-12-24.** PACT-457: the table-of-contents script gets a list of its own.
