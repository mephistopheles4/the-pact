# Review crossings go by template and judgment, with no cross script

No script joins a pair's reports. A session lays out each lens review from the pact's own text, puts the places both lenses flagged (crossings) first by its own judgment, and posts it. Nothing parses a report and nothing refuses one for its shape.

- **The lens's report** follows the template in `pact/review.md`: For the owner, Findings, Trade-offs, Not checked, and Verdict last. It is prose and lists, with no JSON block.
- **The round's layout** is in `pact/posting.md`, "The review record": one comment per round, opening with a layer for people ([ADR 0117](0117-a-review-comment-opens-with-a-human-layer-and-folds-its-data.md)); then, for a pair, the places both lenses flagged, then each lens's own findings, then the Lens dispositions table, then each report verbatim in its own fold.
- **The read for secrets and personal details** before a post is a written rule ([ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md)).
- **The security pair can run at any tier.** Nothing refuses it below Thorough.

## Why

The owner's view: the cross script, which joined a pair's reports and refused malformed ones, made more friction than it helped. In #260's measure, its refusals were the largest single source of lens reruns, 11 each for `adversarial-lens` and `data-lens`. Guards that check the shape of text give way to model judgment, while guards on what can run stay.

## Why a report doesn't open with its verdict

**For the owner** opens with what is wrong, why it matters and what the lens suggests. The verdict comes at the end.

- **A verdict read first anchors everything after it.** The owner often decides from the summary, and a report that opens with "clear" invites a rubber stamp.
- **A pair has two lenses,** so a verdict on top of each report would put two in two places. The round's comment carries one, in its title.

## What this leaves to judgment

- **The shape of a report.** A malformed one is read as it is.
- **The verdict rule** (a high finding that is `new` or `updated`, or a high security or `security?` finding, makes it blocking) is the report template's. The session doesn't re-derive a lens's verdict.

## Not chosen

- **Keeping the script for the join only.** It still needed a parser and a block shape, so the friction would stay.
- **A re-derivation of each lens's verdict and a mismatch mark** (`adversarial-lens`'s F4 on the spec). The owner took it as the script's friction coming back as a rule.

## How this was decided

- **2026-10-11** in mephistopheles4/the-pact#264: the owner decided to drop the script and leave the crossings to the model's judgment, with a template to show them. On spec revision 2 the owner chose proceed with one trim: drop the verdict re-derivation, which became revision 3. The security pair and `unstated-lens` read the spec.
- **2026-12-23.** PACT-402: why a report doesn't open with its verdict moved here from ADR 0054, which is deleted. PACT-403: the page says where the template and the layout sit now, and drops the steps that removed the script.
