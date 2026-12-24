# A review comment opens with a human layer and folds its reports

A posted review round opens with a layer for people: a title line with the verdict and how many rows are for whoever leads, a signal table with one row per lens, one to three Mermaid diagrams, and a count line. The record sits below it: for a pair, the places both lenses flagged and each lens's own findings, then the Lens dispositions table, then each report verbatim in its own fold. The layout is in `pact/posting.md`, "The review record".

## Why

Posted rounds were walls of crossed tables and reports. The owner read them as data, not as a picture of the work, and decided from the table at the bottom. The table is a record; it is not meant for people. A layer on top lets a person see in seconds what is open and what they must decide.

## What holds

- **The human layer may repeat the table,** and nothing reads it back. It is written last, from the final table, so its counts match the table's rows. The table stays the record.
- **The diagrams draw the work, never the review.** How many, and how a type is chosen, is in [ADR 0138](0138-a-review-comment-opens-with-one-to-three-diagrams.md).
- **One status comment per record** shows the latest round and is edited after each. A round's own comment stays as the record, and nothing reads the status comment back.

## What was weighed

- **One bold line and bullets above the folds** (the issue's first shape, spec revisions 1 and 2): the owner prototyped it on that day's rounds and asked for pictures instead, because a short list still read as data.
- **A per-lens list on top:** it repeats the reports' structure; drawing the places where findings meet shows what the lenses found together.
- **The sensitive route** (spec revisions 5 and 6): the security pair asked for a poster check on Mermaid directives and a threat-model line. The owner declined the route ("401 is not sensitive", relayed by the lead), so neither was built.

## How this was decided

- **#401,** with the choices above on its spec revisions.
- **2026-12-23.** PACT-403: the page describes today's layout. The alert boxes, the fold around the table and the fate colours are gone, and so is the poster's check for an open fence ([ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md)). The status comment, once a separate issue (#412), is in.
- **2026-12-24.** PACT-437: the count in the title is for whoever leads the session, not only the owner, because a lead can settle most of those rows.
