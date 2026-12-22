# Software Delivery

When to use: Code changes, specs, fixes, refactors, docs, or tests.

> Shared rules hold across every workflow: `The moves`, `How much checking`, `Lenses`, `Qualities`, `Cost limits`, and `Guards` in the loaded rules file. Follow `A skill I can't invoke.` and `Skill order.` for every skill below.

## Stages

- **Plan**: Kind, size and risk; a tier proposed.
- **Design**: The spec: intent, unhappy paths, decisions.
- **Build**: Test-first; tests and gates decide.
- **Test**: Each claim checked against the ask.
- **Deploy**: Get it ready: checks green, what changed, and how to undo it. The go-ahead is mine. Then you ship it, as far as the project lets a session, and check that it landed.
- **Maintain**: What escaped, and what to change.

**Sensitive work:** auth, crypto and data migrations, and any label under "Sensitive work" in the project's instructions. It means work directly on them, not work that only touches them. When the work matches, say which label and why in the tier proposal, and recommend the sensitive route, at the Thorough tier; I take it or not.

| Stage | Quick | Standard | Thorough | Sensitive route | Lenses offered, and when | Other ways out |
| --- | --- | --- | --- | --- | --- | --- |
| Plan | in the session, no plan | planning model, medium | planning model, high | planning model, high | none | |
| Design | skipped | planning model, medium | planning model, high | planning model, high | `executability-lens`, `unstated-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route | |
| Build | planning model, low | executor model, medium | executor model, medium | executor model, medium | none | |
| Test | planning model, low | executor model, medium | executor model, medium | executor model, medium | `behaviour-lens`, `integrity-lens`: every build; `conventions-lens`, `reader-lens`: standard and above; `adversarial-lens`, `data-lens`: on the sensitive route; `adversarial-lens`, `data-lens`: once, when the change matches the list and the sensitive route wasn't taken | back to Build when a claim fails; back to Design when the intent has changed |
| Deploy | you prepare and carry it out; the go-ahead is mine | you prepare and carry it out; the go-ahead is mine | you prepare and carry it out; the go-ahead is mine | you prepare and carry it out; the go-ahead is mine | none | |
| Maintain | in the session, no plan | planning model, medium | planning model, high | planning model, high | none | back to Plan when a new change starts |
