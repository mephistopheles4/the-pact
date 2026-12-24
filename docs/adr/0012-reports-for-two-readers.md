# A lens report serves two readers, and the session helps the owner decide

A lens report opens with **For the owner**: plain sentences on what it found, why it matters and what it suggests, with no line numbers, codes or paths. After it come the parts the session acts on: the findings with their places and evidence, the trade-offs, what was not checked, and the verdict. The shape is the report template in [`pact/review.md`](../../pact/review.md). [ADR 0064](0064-review-crossings-by-template-and-judgment.md) says why the verdict comes last.

A lens gets its input as local files. Its report is posted in the work's record word for word, in a fold, and never retold. [`pact/posting.md`](../../pact/posting.md) says how, and which report stays local instead.

After a report, the session settles what it can and logs it. It brings the owner each real choice as a checkpoint: its own pick with the reason, not a list of open questions.

## Why

- **The human stays above the loop.** The owner owns the work and may choose not to go deep. Reports and decisions are sized to that.
- **The reports were written for machines.** They were full of line numbers, severity codes and file paths, a record the owner could not read.
- **Verbatim, because a summary decides for the owner.** Retelling changes a report, like a game of telephone. So the text is made readable at the source, and the session does not retell it.
- **A pile of "your call" items left the owner with decisions and no understanding.** A session that sorts, fixes and recommends leaves only the real choices, and the owner can take a recommendation without reading the detail.
- **Local files in, a comment out.** A lens cannot ask for more, so it gets its input written to files. The posted comment is the record, not a separate kept file.

## How this was decided

- **2026-09-29.** Raised by the owner while probing the hand-over-the-trigger work (#11). Specified in mephistopheles4/the-pact#12.
- **2026-09-30.** Built in mephistopheles4/the-pact#16.
- **2026-12-23.** PACT-404: the page named the four reviewers the lenses replaced, and had the verdict open the report.
