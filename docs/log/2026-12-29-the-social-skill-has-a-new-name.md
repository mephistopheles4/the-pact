# The social skill has a new name

PACT-510. `coreyhaines31/marketingskills` renamed its `social-content` skill to `social` in its v2.0. The Social Media Post playbook still asked for the old name, which the pack no longer has. The playbook, the builder and the Scriptorium page now name `social`. `copywriting` and `seo-audit` still have those names in the pack.

## A saved setup with the old name

- **A setup that never changed its playbooks** saves none of them, so its next install brings the new name.
- **A setup that saved its playbooks** keeps `social-content`, since the saved text is the person's. A builder file with the old name builds the page with no refusal. After this change its Social Media Post playbook differs from the pact's, so the page counts it as the person's own edit.
- **What the person sees.** With the old skill still installed, the playbook works as before. Without it, the page marks the skill Missing once the builder file lists their skills. Its hint then names the old skill, as the saved text does.
- **What to change.** Ask the agent to change each `social-content` in `~/.pact/builder.json` to `social`: two skills and the skill pack line. Then press Send on the page it opens, and install. Inspect can rename the two skills but not the pack line.

No upgrade step was added: the name is text the playbook prints, and a person may still have the old skill.

## Record

- PACT-510 (Linear): the request, the check on a saved setup and the review.
