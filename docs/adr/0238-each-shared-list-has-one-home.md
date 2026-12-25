# Each shared list has one home

PACT-450. The installer, seam A, the renderer and the builder each kept their own copy of the same lists, such as the command names and the banned settings, and tests held the copies equal.

## Decision

- **A list, value or pattern that two of the gate's scripts use is declared once,** in `gates/shared.mts`, and each script imports it from there. No script exports another's list again, and a test fails when one of them declares its own copy or passes one on. The settings, marks and templates only the renderer and the page's build use stay in `gates/render-core.mjs`, which exports them. The cleaner's deny and ask rules live in `gates/install-core.mts`, with the other rules the install writes.
- **The page's build imports what it shows.** `builder/build.mts` no longer reads the renderer's code as text and picks lists out of it. The page's own script still never imports the renderer.
- **The two readings stay apart.** Seam A's `classify` and the install's `expectedCopySet` each still work out where a file goes, and `matchCopySet` still refuses when they disagree. They now read the same names.
- **Four places keep their own copies.** `gates/install.mjs` runs before anything is staged, the shared guard and the compact hook run on their own once installed (the hook keeps the auto-compact window's least and most), and `WINDOWS_RESERVED_RE` differs between its users on purpose.
- **The page's own scripts still keep copies,** and the renderer decides at install. The command names and the tool names sit beside the page's descriptions, and a test holds each equal to the shared list. The parts' names (`PART_MARKS`) are compared with the renderer's `EDITABLE` by the build. The decision models, the block size limit and the number of playbooks are written out with nothing comparing them.
- **A merged value keeps a check that can fail.** Each was changed once on purpose, and the test that failed is named in PACT-450's Test record. A value no test caught has its expected value written out in a test.

This amends [ADR 0070](0070-the-builder-is-part-of-the-pact.md) and [ADR 0074](0074-pact-tools-are-opt-in.md), which described two copies held equal. It adds to [ADR 0032](0032-gate-modules-split-into-a-core-and-a-thin-wrapper.md) and [ADR 0039](0039-the-install-is-a-node-bootstrap-and-a-staged-runner.md): the install's core and the checks' cores import the same lists.

## Why

An equal copy checked nothing: the test only made a person write each change twice. What catches a wrong file is the second reading, and that stays.

## What it costs

- **A wrong name in the shared list is wrong for both readings.** Before, a mistake in one copy failed the test that compared them. Now a test with the expected value written out catches it, or the review of `gates/shared.mts` does.

## How this was decided

- **2026-12-24.** PACT-450, in two pull requests: first the lists the scripts could import at once, then the ones the page's build read out of the renderer's text, with the renderer's own settings kept where they are.
- **2026-12-24.** PACT-154: the page takes the test of refused characters from `gates/shared.mts`, so that copy is gone ([ADR 0240](0240-the-scriptorium-page-sends-its-setup-to-the-agent.md)).
