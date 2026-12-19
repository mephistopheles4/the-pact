# 2026-12-19: gh tokens take the app's own permissions (`PACT-301`)

The owner gave the agent apps Code scanning alerts: Read and accepted it, and the Claude app still got HTTP 403 on athanor's code-scanning alerts. gh-app asked GitHub for a fixed list on every `gh` token, and the read token a plain `gh api` GET gets had its own fixed list; neither held `security_events`. A cached token also kept its old permissions for up to an hour.

- **gh-app.** Both `gh` sets are now built from the installation's own `permissions`: a write, or the `-R` entry, at each key's held level; a read at read, less `workflows` and `profile`. Keys and levels that aren't GitHub's shape are skipped unprinted, nothing left asks for `metadata: read`, and a missing grant is refused `shape`. The `git`, `post` and `pull-request` sets are unchanged.
- **The never list.** No `gh` token asks for `administration`, `repository_hooks`, `environments`, the three secrets keys, `repository_advisories`, `secret_scanning_alerts`, `actions_variables`, `members`, `team_discussions`, `custom_properties_for_organizations`, or a key starting `organization_` or `enterprise_`. Each would let a steered session turn off the rulesets, leave a route out that outlives the token, write secrets, publish an advisory, read secret values or reach past the repo. `checks` and `statuses` go no higher than read, so a session can't post a passing required check. It narrows "your app settings decide", the owner's go-ahead; that is the owner's call.
- **refresh** now revokes and deletes the provider's cached tokens once its writes succeed, so a permission change holds at once. It ends other sessions' current tokens too.
- **What it costs.** Every grant outside the list reaches every session, at write, through any pinned app (`--provider`). A permission GitHub adds later passes once granted. Alert permissions granted at write would let a session dismiss alerts; `threat-model.md` names that residual.
- **Docs.** `agent-identity.md` says what a `gh` token holds, the list, when to run refresh, and adds repo checks to the leaked-key order; `threat-model.md` updates the controls that stated the fixed list.

## Record

- Issue: `PACT-301`. The spec, two design rounds and the lens reports are on it.
- Rollback: restore the fixed `gh` and `gh-read` sets and keep refresh's cache drop, install, then refresh each provider. A full revert leaves the wider tokens in use up to an hour.
- Not built: capping alert permissions at read; listing the user-account keys on the never list. PACT-287 replaces this file.
