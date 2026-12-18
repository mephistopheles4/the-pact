# PACT-283 · GitHub host for the poster and gh-app

Parked pending a real use case (decision 71) · Revision 2 · Base `443dc1fe`

## S1. Outcome and scope

An owner can pin an agent GitHub App on GitHub Enterprise Server (GHES), use the pinned identity through `gh-app` and its Git and gh entry points, and post through the poster. An unpinned owner can configure the poster for GHES. Existing installations default to `github.com`.

Today `gh-app` hard-codes the API origin, owner identity reads, credential host and repository host checks. The poster hard-codes the destination for reads and writes and the URLs it builds or verifies. Changing only the CLI destination would leave token issuance, identity verification and post read-back on different hosts.

PACT-283 owns the shared host and token contract. PACT-281 owns Antigravity's gh environment installation and launch wiring. The two changes meet at the shared shim and its installed environment.

## S2. Proposed host contract

1. Add one optional top-level `host` to `~/.pact/github.json`. All providers in that pin share the host, just as they share the owner record. `gh-app setup --host <hostname>` sets it on first setup. Subsequent setup uses the pin's host if omitted and refuses a different host while any app is pinned. To move hosts, use `forget` on the old host before re-pinning. A legacy pin without `host` resolves to `github.com`.
2. With no active pin, the poster reads an optional `{ "host": "<hostname>" }` from owner-local `~/.pact/poster.json`. An absent file or absent field defaults to `github.com`. A present malformed, unreadable, linked or nonregular settings file refuses with a `NEXT:` line. An active pin with unavailable tooling refuses as well. An active pin supplies the poster host and both identities for that operation. Derive the settings root from the OS account home, as Signet does, across the tool, install and guard readers. The post file, checkout, remote, gh flags and inherited environment cannot choose the credential destination.
3. Normalize DNS hostnames to lowercase. Require the resulting URL's canonical host to equal that DNS name. Refuse empty or invalid labels, URLs, user info, ports, paths, trailing dots, IP literals, and names that GitHub CLI aliases to another host or treats as cloud (`*.github.com`, `github.localhost` and its subdomains, `ghe.com` and its subdomains). Use HTTPS with certificate verification. Derive `https://api.github.com` and `https://github.com` for the default, and `https://<host>/api/v3` and `https://<host>` for GHES.

**Trade-off.** One host per pin limits mixed-host use and preserves the current shared-owner model. It makes the credential destination explicit and keeps existing public installs compatible without a live migration. The driver is compatibility with existing pins while keeping each operation on the owner-selected host.

## S3. Route and failure behavior

- **App lifecycle.** Resolve the host before setup reads the owner or tests the key. Use one checked snapshot of host, provider and app identity through attestation, cache lookup, mint, send or credential return, and cleanup. A reread during an operation must match that snapshot or stop. Use it for owner, app and bot attestation, installation lookup, token minting, public-read anchors and revocation. Preserve the current permission sets, rollback and TLS/redirect checks. Scope enterprise private-key slots by host and provider, and caches by host, provider and app identity, including negative entries and anchors. Keep legacy public entries in the public namespace. Refresh and forget use the existing pin. Revoke cached tokens only where the issuing host is known. Drop a cache entry of unknown provenance locally without sending its token.
- **gh and Git.** Use the current public gh argument contract. For GHES, allow relative `gh api` endpoints and documented built-in command forms whose final destination the wrapper can establish before minting. Validate positional URLs as well as hostname, repository and remote selectors. Disable alias and extension dispatch in this route and refuse unsupported or ambiguous forms with `NEXT:` pointing to a supported form. Set the selected host and host-qualified repo where applicable, clear inherited token and routing variables, and inject only the selected app token into the validated child (`GH_TOKEN` for public GitHub, `GH_ENTERPRISE_TOKEN` for GHES). Treat the latter as valid for any GHES server and bound its use by validated dispatch, not by the variable name. Generate and verify the Git credential section for the selected HTTPS host. Return credentials only for matching requests. Preserve public Git owner fallback. On GHES, an uncovered repository returns a refusal with a `NEXT:` line so the helper does not hand out the owner's enterprise credential. Retain the installed shim's placeholder login and guard checks on GHES through the same host-aware rendering and verification used by setup, install and status.
- **Poster and owner calls.** Resolve the host once before remote operations. With a pin, use the selected bot for writes and the owner for required reads on the same host. GHES setup, attestation, refresh and poster owner calls strip all four inherited token aliases, routing variables and debug overrides before the first authenticated request, then use the login saved for the selected host. Require the existing identity checks before writes. Preserve the public unpinned poster's deliberate environment-token route and its `as` check. Apply the selected host to every API call, returned-URL check, tracker reference, web link and read-back. Keep post `repo` as `owner/repo`. Pin failure or a destination mismatch stops the operation before a write. Preserve existing read-back handling after a write.
- **Shared readers.** Update the installer and hook pin readers and their exact placeholder checks together with the tool. Protect the owner-local poster config like the pin. The fixed-project tracker-author checker keeps its existing repository destination and accepts approvals only from identities verified on that destination. An incompatible pin fails closed with a way forward. Keep the same behavior across Claude Code, Codex and Antigravity on Windows, macOS and Linux.

## S4. Acceptance and evidence

1. **C1 · Compatibility.** Existing fixture pins and owner-mode poster calls without host configuration still use public GitHub. Existing command, post, and default result formats remain compatible.
2. **C2 · GHES app path.** In one test scenario, configure a synthetic GHES host, set up and attest the app, mint a repository-scoped token through the GHES REST base, exercise gh and Git credential routing, and post and read back through the poster. Assert the host, identity and token scope observed at each boundary. Verify cleanup targets the original host.
3. **C3 · GHES owner path.** With no pin and a configured GHES host, the poster reads, writes and verifies the response on that host through the owner route. Verify generated links use its web base.
4. **C4 · Refusal and isolation.** Use sentinel credentials to observe the final client request host and authorization, including a positional URL targeting a second GHES host. Conflicting selectors, inherited owner tokens and home overrides, invalid host data, unsupported dispatch and a pin change between stages must cause refusal or use of the original validated route before any wrong-host request. Exercise same-named repos on different hosts, GHES Git no-installation refusal, the installed placeholder, the fail-closed readers, refresh and forget. A pin or identity check failure keeps the poster out of owner mode.

Use injected HTTP and process fixtures to check the real entry-point flow without live credentials. Extend the existing gh-app, poster-app, installer, guard and refusal tests. At Test, record `gate`, `gate-macos` and `gate-windows` on the reviewed head and the host type check. Fold approved usage and scope into the existing agent-identity and poster guides.

[GitHub Enterprise Server installation authentication](https://docs.github.com/en/enterprise-server@3.21/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app) · [GitHub CLI environment](https://cli.github.com/manual/gh_help_environment)

## S5. Outbound boundary for approval

The configured GHES instance, its operators and any TLS terminator trusted for that instance can receive signed app JWTs, installation tokens, owner credentials used for that server, and private repository or post data. The signing key stays local. The base threat model records the public GitHub flow. Approve the new recipient class on this spec and document the enterprise flow, TLS trust and existing trusted-machine limits in the implementation's threat-model delta. Configuration of a particular server is an explicit owner action.

## Checkpoints

- ⚑ **cx-host-283 · Thorough sensitive route, decision 69.** The owner selected the security pair on the spec and the diff because this change directly selects the destination of app credentials. The separate Design spec-pair offer remains open.
- ⚑ **cx-host-283 · Host contract proposed.** The pin wins for app operations, owner configuration supplies the unpinned poster host, and absent host means public GitHub. Explicit re-pinning makes a host move reviewable and avoids mixing credential state. Pending approval.
- ⚑ **cx-host-283 · Lead decision 66.** Publish through the lead's Homunculus connector. The common host/token contract is PACT-283's seam with PACT-281's Antigravity lifecycle wiring.
- ⚑ **cx-host-283 · Outbound boundary open.** Approve the configured GHES recipient class in S5. The proposed GHES helper refuses on uncovered repositories to keep the owner credential out of the app path. The public fallback retains its existing scope.
- ⚑ **cx-host-283 · Parked, decision 71.** The owner is waiting for a real use case. Preserve the spec and security review on the branch. Publication and approval are pending.

## Why this exists

No owner words started the intent. It came from finding F33 in the owner-setup audit, recorded on PACT-283.

No owner words started the task. The lead started this session to plan how the poster and gh-app take the GitHub host from the pin or config and submit that plan for approval.

## Understood intent

The host-routing design and review are retained for a future use case. The proposed contract is unapproved.

Signed: cx-host-283
