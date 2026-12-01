---
description: The owner's "why does this exist?", meant to be typed by the owner.
argument-hint: "[file-rule-or-decision]"
disable-model-invocation: true
---

# trace (`/pact:trace` / `pact-trace`)

Act only if the person's latest message names this command; otherwise say so and stop.

Run a read-only investigation explaining why the referenced code, rule, or
decision exists, what alternatives were weighed, and what breaks if it changes.
Cite only code, docs, and records you directly observed. Change no files.
