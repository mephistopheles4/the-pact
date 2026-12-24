# The coverage hint is removed

PACT-392. Replaces ADR 0178, under which an opt-in tool, `coverage`, asked a decision model whether the threat model already covered a security finding, and showed its answer as a hint.

## Decision

- **The hint is gone, with everything that existed only for it:** the tool, its rule in `posting.md`, its docs page, this repo's `docs/threat-entries.json`, and the hosted model Jev, which only the hint asked.
- **A configuration that still names it installs.** `coverage` on the `tools` list and `jev` as the `decision-model` turn nothing on, and the dry run says so in one `NOTE:` line. Nobody has to edit a file because the pact dropped a tool. A name that was never a tool is still refused. Scriptorium opens such a configuration, and leaves both names out of what it saves.
- **An install deletes the script it installed.** It leaves the hint's log, `pact-coverage/` in the Claude home folder, and the list of repos for Jev, `~/.pact/coverage.json`, which are the user's to delete.
- **Clef stays,** with `clef-flash` and `clef-full`. The threat-model reference's placement call still asks it.

## Why

The owner, asked on 2026-12-24 whether to drop the hint or keep it until its trial ended: "Yeah, remove it."

The local log held 370 lines, every one answered by the local Clef, none by Jev. In 192, all on one project, the tool had found no threat model to compare with. Of the 178 real checks, 163 answered "no entry found", 14 "unsure" and one was not looked into. None answered "likely covered", the one answer that could have saved the owner a decision. The hint ruled on nothing, so no check is lost.

## What it costs

- **Nothing points out that an accepted class may already cover a finding.** The session places each finding against the threat model itself, as before the hint.
- **The trial never measured how often the hint was right, wrong or missed something,** so this rests on the log.

## What still holds from ADR 0178

- **A hint like it that blocks, asks or notes on its answer** needs its own spec, and a calibration against the owner's rulings.
- **A hosted model is asked only by the user's own choice, per repo.** No project file picks one, and nothing falls back to one.
- **TypeSafe is no longer a provider the threat model names.** Its terms, as read, stated no retention limit. Bringing it back changes the threat model, which is the owner's call.
