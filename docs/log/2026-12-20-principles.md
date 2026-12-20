# Two moves take in subtract-first and lessons-into-structure

PACT-346. The owner planned to reword two of pstack's principles (backnotprop/pstack, MIT), "Subtract before you add" and "Encode lessons in structure", into the pact's rules in the pact's own words. On PACT-343 the owner allowed rewording borrowed text: "If it's safer to reward slightly, let's go for it. We can always scan to see how we do things and reward it our way."

- **The guardrail check.** `/pact:augur` carries both in its fix order, but only when the owner types it, after the fact, and it fixes nothing. The Hardening and Tests added costs cut speculative guards and tests, not dead code or a second way to do one task. Nothing told a working session to take the structural fix for a repeated correction, or to remove the instruction it replaces. Both had a gap, so both went in, each with its reason in `docs/rule-reasons.md`.
- **Where they sit.** In two existing moves, keeping four: Sense the work gains "Before we add, we look for what can go: what the change leaves dead, stubbed or done twice goes first, and the new work builds on what is left." Think before doing gains "A lesson learned twice goes into structure where structure can hold it: a check, a type, a script. Then the structure is the whole fix: the instruction it replaces goes, and none is added beside it. A lesson that needs judgment stays in words, made plain and shown with the failure it prevents." They are practices with or without AI, which is what a move is.
- **One softening on purpose.** pstack's "default to subtraction" reads here as "we look for what can go", in the moves' voice.
- **The size cap.** The gate held the rendered rules under 14000 bytes, and this wording went over it. A shorter wording, which cut another rules sentence to make room, was built and then dropped: the owner liked the fuller wording and kept the rest of the rules text. PACT-358 (#947) now holds the rules under the lowest cap a harness sets, Antigravity's 24000 bytes, on the owner's "Go ahead with that, please." (decisions 584 and 589 on PACT-346).
- **The same change** carries the builder's default moves, the rendered rules, the Scriptorium page, the site's moves page and the reference's moves table. An owner who edited their moves keeps their own text.

## Record

- PACT-346 (Linear): the spec is the document on the item; the Design round, the spec approvals, Test round 1 and the decisions are its comments; Test round 2 follows there.
