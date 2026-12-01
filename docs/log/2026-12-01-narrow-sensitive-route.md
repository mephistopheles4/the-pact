# 2026-12-01 — Narrow the sensitive route to the owner's three labels (PACT-148)

**Change:** Restricted `DEFAULT_PARTS.sensitive.items` and `pact/rules.md` to `auth`, `crypto`, and `data migrations` (dropping `input validation`), added narrow label definitions directly in `compileSensitive(p)` and `pact/review.md` Threat Model step 2 (explicitly excluding role rules between the owner's own local processes), removed session-judged widening (`"or you think it sensitive otherwise"` and `"flag"` wording), updated `executability-lens.md`, `unstated-lens.md`, and `behaviour-lens.md` so lenses do not raise the sensitive route or `high` findings from local role rules, changed `Review rounds` `high` security stage reopens to an owner offer, and allowed `low` closed/non-step-5 security rows and steps 2–4-cleared `security?` rows to settle without `Owner's call`.

**Why:** Local role rules and heuristic wording in the unconfigured default rules, lenses, and review procedure widened routine work into thorough security-pair runs, automatic stage reopens, and `never auto` checkpoints without matching external boundaries in `docs/threat-model.md`.

**Refs:** `docs/spec/0019-narrow-sensitive-route.md`, `PACT-148`
