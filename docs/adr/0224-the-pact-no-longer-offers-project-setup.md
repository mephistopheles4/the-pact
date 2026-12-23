# The pact no longer offers project setup

PACT-375. Replaces ADR 0210, under which each session offered the setup once.

## Decision

The `Offer setup once` text leaves the rules file, with its Scriptorium switch. The owner runs `/pact:inscribe` when they want it, and it no longer notes the project in `~/.pact/projects.txt`.

- **`setup-offer` is a retired setting,** as `checkpoint-stops` is: `true` or `false` in a saved configuration, project file or builder file is ignored with a warning, and any other value is refused.
- **The install's closing line stays.** A first install still names `/pact:inscribe`, unless that command is off. A saved `setup-offer: false` no longer hides it.
- **`~/.pact/projects.txt` is left alone.** Nothing reads or writes it, and the install doesn't delete it.

Two more sentences leave "Pick a playbook": the pointer to `/pact:scriptorium`, which `/pact:help` covers, and the line saying which sections hold in every workflow, which opens each shipped playbook and each one Scriptorium compiles; `/pact:help` has a playbook made in chat copy it.

## Why

The rules file goes to every kind of work, and these spots repeated or explained the pact itself.

## What was weighed

- **A hook at session start that makes the offer.** Not taken when the offer was first built: it needs a script, install code for three hook formats, a program at every start, and one more trust step in Codex.
- **The audit of a project's setup, `/pact:winnow`, as a lens.** Not taken: a lens reads one change, and the audit reads a whole project. It stays a command the owner types.

## The cost

A project with no threat model gets no reminder of its own. A stage table pasted into the rules file, or a playbook written by hand, doesn't carry the shared-rules line; the sections it named stay in the rules file for every session.
