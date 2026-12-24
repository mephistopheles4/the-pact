# A review comment opens with one to three diagrams

Each review round's comment opens with a title line, a signal table, 1 to 3 Mermaid diagrams and a count line, written last from the final Lens dispositions table. [`pact/posting.md`](../../pact/posting.md) holds the rules, under "The review record" and "Diagrams", and [`pact/review-diagrams.md`](../../pact/review-diagrams.md) the format and the pin colours. The shape of the rest of the comment is in [ADR 0117](0117-a-review-comment-opens-with-a-human-layer-and-folds-its-data.md).

- **Every comment has 1 to 3 diagrams.** A round with few findings or none still gets one, drawing how the change works now or what the spec covers. A diagram draws the work, never the review.
- **The sentence first, then the type.** The session writes the one sentence the diagram must explain: what the owner needs to understand to decide, or to trust the result. It is the diagram's heading, and the type follows from a table keyed by the reader's question.
- **A flowchart is never the default.** A comment holds at most one, used only when no other row answers the sentence.
- **Pins are on flowcharts only,** and carry one colour meaning, the finding's severity, with a fixed finding green.
- **The signal table** has one row per lens that ran: its signal (the mark of its most severe open or Owner's-call finding, or a neutral mark) and one line in the session's own words. N in the title line counts the rows that need a decision from whoever leads, not a drafted fix waiting on the owner's word.
- **Severity marks:** 🔴 high, 🟠 medium, 🟡 low, in the lens's report, the dispositions table and the signal table.
- **An open security finding is shown by its part and class,** on a flowchart whatever the question, and never as the steps of its path.
- **A fix not yet decided is labelled "proposed, not yet decided".**

## Why

The owner said: "i just want to be able to see 1 to 3 diagrams per review comment that way i can quickly understand what the review is saying". The owner also said the old rules "always produced one diagram and it was a flow chart like 90% of the time".

- **Asking what the reader needs, not what the situation is.** Of 44 diagrams in review comments across the owner's three repos, 38 were flowcharts. The first row of the old table, findings across parts, fit every round, and nothing asked what the reader needed explained. A back-test of three past rounds on the question-first table gave one sequence diagram, and two flowcharts that said why location was the point.
- **The question-first table (#432) did not stop the habit alone.** It put the flowchart last, and the flowchart still won. The at-most-one and only-when-nothing-else-answers rules are there for that.

## What was weighed

- **The diagram alone, or with the title and count lines only.** The title and count lines give each round the same opening for about 100 words. The signal table was left out at first and came back when the owner asked for it, after a trial on three past rounds.
- **Alert boxes.** Not taken: the owner asked only for diagrams.
- **A zero-diagram case for a small round.** Not taken: the owner wants diagrams generously.
- **Colour on every diagram type.** Not taken: it needs a styling rule per type.
- **A poster check on diagram types or headings.** Not taken: the measure was a tally of the next ten reviews, if the owner asks for it. An eval case was not taken either: "why do we need evals?"
- **Showing an open security finding as a sequence.** Not taken: a post can be public, so it is shown by part and class.

## What it costs

A session reads the rules before a post. The verbatim report in the same comment may still hold the steps of a security path, which the threat model's "Posts are public" covers, so the label rule only keeps them out of the picture.

## How this was decided

- **2026-10-29.** #432 made the diagram start from the reader's question. ADR 0123 held this.
- **2026-11-05.** #478, standard tier, brought the diagrams back after #466 had cut the review procedure to a minimal one, and added the signal table and the severity marks. The owner's words came by relay. The one colour meaning for pins was the lead's pick, which the owner can reverse.
- **2026-12-23.** PACT-408 took in what still held of ADR 0123 and deleted that page. This page still said the poster checks the diagram fences and the dispositions table, which it stopped doing ([ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md)), had a timeline among the types, and told of withheld lenses, which no longer exist. The comment that corrected a diagram GitHub failed to draw went with #466's cut.
- **2026-12-24.** PACT-437: the count in the title is for whoever leads the session, not only the owner, because a lead can settle most of those rows.
