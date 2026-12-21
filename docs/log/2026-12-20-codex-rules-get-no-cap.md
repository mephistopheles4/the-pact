# Codex's rules get no cap

PACT-349. `harnesses/known.json` gave Codex's rules `sharedCap: 32768`, so the install refused rules over 32,768 bytes and, above half of that, warned that project files share the rest. Codex has no such limit: its 32 KiB budget (`project_doc_max_bytes`) covers project `AGENTS.md` files only, and the pact's rules go in the global `~/.codex/AGENTS.md`. This loosens a bound, so it is a spec change; the lead approved the spec, revision 2, in decision 635, recorded on PACT-349.

- **No cap for Codex.** Its entry sets neither `cap` nor `sharedCap`, as Claude Code's doesn't. Codex enforces no limit on the global file, so a number of our own would have no source to check it against.
- **`sharedCap` stays** for harnesses people describe themselves, with its refusal and its warning. No harness in `harnesses/known.json` sets it now.
- **What still bounds the shipped rules:** the gate holds them under the lowest cap of any known harness, Antigravity's 24,000 bytes.
- **Codex's docs disagree, and are wrong here.** Their AGENTS.md page speaks of a "combined size", which reads as one budget for global and project files. The source, `core/src/agents_md_manager.rs` at `rust-v0.173.0`, says "The limit applies only to project files", and PACT-339's probe loaded a 200 KB global file whole. A later re-check should go by the source and a probe, not that page.
- **The bad case:** Codex rules over 32,768 bytes render with no refusal and no warning. The test fails with the old `sharedCap` back in place.

## Record

- PACT-349 (Linear): the spec is a document on the item; the spec review, the approval and the Test review are its comments.
- PACT-339: the re-check that found it, in [its log](2026-12-20-codex-limits-re-verified.md).
