# ADRs say only what holds now, and a test holds the rule

PACT-401, step 1 of PACT-156. A replaced decision used to stay in `docs/adr/` with a "Superseded" line on top, and sessions read it as if it still held.

- **The rule** is "When a decision changes" in [work records](../agents/work-records.md#when-a-decision-changes), with its reasons in [ADR 0232](../adr/0232-an-adr-says-only-what-holds-now.md).
- **28 ADRs that a newer one replaced are deleted:** 0004, 0005, 0015, 0018, 0020, 0022, 0023, 0025, 0038, 0076, 0083, 0087, 0088, 0091, 0122, 0125, 0130, 0155, 0157, 0158, 0162, 0169, 0197, 0202, 0208, 0209, 0210 and 0212. What was still true in them moved first, to 0012, 0063, 0094, 0165, 0176, 0177, 0191, 0213, 0216, 0222 and 0224. The index's [Deleted list](../adr/README.md#deleted) names each one, what replaced it, and the commands that bring it back.
- **0126 is rewritten and renamed.** It said the pact has no rules on secrets or personal details, but the read before a post has looked for both since November. `docs/poster.md` said the same, and is fixed.
- **0221** no longer quotes a Checkpoints text that 0225 replaced.
- **Read against today's repo,** 0132, 0177 and `docs/poster.md` also changed where they no longer matched the threat model or the poster's scan.
- **0184 and 0214** say where the checks' packages live since the move to `gates/`, in place of a line on top pointing to 0229.
- **The test,** `gates/tests/adr.test.mjs`, fails on an ADR that carries such a line, on a relative link to an ADR that isn't there, on a number used twice, and on a number with neither a page nor a row. The 68 pages that still carry such a line are listed in it by the item that rewrites them, and a page must leave the list once it is rewritten.
- **Links in older logs** to a deleted ADR now go to the file on GitHub.

## Record

- PACT-156: the plan, and the approval it was built on.
- PACT-401: who compared which page with its new home, the Test rounds and the checkpoints.
