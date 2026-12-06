# 2026-12-05: the sensitive route builds on the executor model at medium, in the rules text too (`PACT-182`)

The pact's own text, used with no configuration, said sensitive work is "thorough, planned and built on the planning model at high". The default configuration, which Scriptorium shows and a home install renders, planned on the planning model at high and built on the executor model at medium. The two gave different answers, and the Tiers help page stated both. The owner picked the default configuration's side: Scriptorium is the source of truth.

- **The rules text follows the default configuration.** `pact/rules.md` now says "thorough, planned on the planning model at high and built on the executor model at medium". The software-delivery playbook's sensitive-route column says `executor model, medium` at Build and Test. The built-in fallbacks agree: `DEFAULT_PARTS.sensitive.build` in `builder/parts.mjs`, and the pact's own choices in `gate/shared.mjs`'s `fillSensitive`.
- **This undoes a choice in spec 0019.** That spec kept the build on the planning model at high when no configuration is set. The owner changed it explicitly. The security pair still reads the spec and the diff on the route.
- **The default configuration no longer sets a `sensitive` key.** Its route now equals the rules text's, and the builder writes only the parts that differ. What it renders is unchanged.
- **A gate test stops the drift.** `default-config.test.mjs` fails when the default configuration carries a `sensitive` key, which happens whenever the preset's route and the rules text differ. A mutation that set the preset's build back to the planning model at high failed it.
- **Docs follow:** README (sensitive work, models, FIG. 02), `CONTEXT.md`, `docs/rule-reasons.md`, and the cloud copy.

**Rolling back:** revert the merge, run `node builder/default-config.mjs` and `node cloud-sessions/gen.mjs`, and apply the install.

## Record

- Issue: `PACT-182`
- Spec, owner's words as relayed, checkpoints, and the Test records: comments on `PACT-182`
