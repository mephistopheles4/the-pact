# The sensitive-work list moves to the workflow files

PACT-374. The owner asked why the rules file has a sensitive section when Scriptorium already sets the list, and noted that the pact is for development, social media marketing and other workflows alike.

- `pact/rules.md`: the sensitive-work section and the project-labels line are gone. "A guard names its attacker" now says "the workflow's sensitive-work list", as do `pact/references/threat-model.md`, `executability-lens`, `unstated-lens` and `/pact:winnow`.
- `pact/workflows/`: each file has the paragraph above its stage table. Social Media Post offers the security pair at Polish & Check, and Website once at Check when the route wasn't taken.
- `gate/shared.mjs`: `sensitiveParagraph` holds the wording, and `fillSensitive` puts it into a workflow's text. The renderer, the builder and the page share both.
- `gate/render-core.mjs`, `gate/install-core.mjs`, `gate/install-run.mjs`: the `sensitive` key and a saved edit of that part reach the workflow files. New lines: `SHIPPED-WORKFLOW`, `SENSITIVE-KEPT` and `SENSITIVE-ROUTE`. New refusals: `render-sensitive` and `workflow-source-hash`. The dry run warns when a paragraph typed by hand keeps the key out, and when the key sets a model or stage no table shows.
- `builder/`: a save writes the key and never the paragraph; the page shows the workflow files as the install writes them.
- `pact/review.md`: the lens brief carries the list, which a lens can no longer find in the rules file.
- `evals/cases/auth`: the case reads the Software Delivery file, and no longer allows for the repeated offer. It has not been run since.
- [ADR 0222](../adr/0222-the-sensitive-work-list-lives-in-the-workflow-files.md) records the choice and its cost.

## Record

- Issue: PACT-374 (spec approved by the lead in decisions 888 and 890; the owner approves the paragraph's wording on the pull request).
