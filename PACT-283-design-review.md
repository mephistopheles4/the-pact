## Design round 1 on spec revision 1: findings, 1 for you

The security pair read revision 1. The dispositions below point to the proposed revision 2. The owner parked PACT-283 pending a real use case in decision 71. The findings are retained for that decision.

| Lens | Signal | Summary |
|---|---|---|
| adversarial-lens | ⚪ | The CLI's enterprise token is usable across GHES destinations. Revision 2 requires validation of the final destination before minting. |
| data-lens | 🔴 | GHES introduces a credential and data recipient. Revision 2 names that outbound boundary for approval. |

```text
OS-account settings → trusted host → checked destination → scoped credential → configured GitHub instance
```

5 drafted fixes · 1 open · 1 noted

Both lenses flagged owner credential selection and the addition of an enterprise recipient. The adversarial lens identified destination selectors outside the existing flag checks and the expansion of Git owner fallback. The data lens identified ambient home selection and the need to carry issuer identity across each stage.

| Finding | Disposition | Revision 2 response |
|---|---|---|
| A1 · CLI final destination | drafted fix | Validate all supported destination forms, fail before minting when unresolved and observe the actual request and credential in C4. |
| A2 · Ambient GHES owner token | drafted fix | Strip token aliases and routing before owner calls and use the saved login for the selected GHES host. |
| A3 · GHES owner Git fallback | drafted fix | Refuse on an uncovered GHES repository and keep the existing public fallback. |
| D1 · New GHES recipient class | open | Owner's call on S5. The configured enterprise instance, its operators and trusted TLS termination can receive authenticated traffic. |
| D2 · Ambient settings root | drafted fix | Use the OS-account settings root, refuse invalid present settings and exercise inherited home overrides. |
| D3 · Owner credential selection | noted | Covered by A2. Base `ownerEnv` calls `cleanEnv` before removing additional overrides. The unpinned poster had the separate ambient-token path. |
| D4 · Issuer continuity | drafted fix | Carry a validated operation snapshot through token and fallback decisions, and revoke only on known issuers. |

+++ adversarial-lens: blocking

```text
**For the owner.** The current design can give GitHub CLI an enterprise app token that the CLI will use on a second enterprise server. Bind the token to the pinned server and verify the CLI’s final destination before minting. The design should also specify how the unpinned poster selects an enterprise login and whether the Git helper may return the owner’s enterprise credential when the app lacks access.

**Threat model and red step.** At base `443dc1fe`, the relevant boundaries are **Text into a session** and **What leaves the machine**. An outside contributor can supply a link or command suggestion that a steered session passes to a local tool. Their objective could be to receive an app token, redirect a post, or cause a Git operation to use the owner’s credential. The owner’s computer stays out of scope except where outside input steers a session. Sending credentials and posts to the configured GHES instance is a new destination within the existing outbound boundary and calls for a step 5 checkpoint.

**Findings**

- 🔴 **High · New · S3 gh and Git, S4 C4. The GHES token variable does not bind the token to the pinned server.** GitHub CLI accepts positional issue URLs and gives their destination priority over its base repository. It selects the enterprise environment token for any GHES host. Passing a qualified repository and checking repository flags, hostname flags and remotes leaves the CLI’s final request authority under-specified. The base recognizes positional destinations and aliases, and its repository permission limit constrains token use at the issuer. No named control prevents the second server from receiving the bearer token. The client behavior is confirmed in source. Exposure is likely if the existing checks are carried forward with the proposed environment variable. Require validation of the final destination for supported command forms and refusal before mint when it cannot be established. Supply the credential only to the exact pinned host and assert the final destination and authorization at the client boundary. STRIDE disclosure and tampering. ASVS V4, V9, V12. [GitHub CLI issue command](https://github.com/cli/cli/blob/trunk/pkg/cmd/issue/comment/comment.go), [GitHub CLI token selection](https://github.com/cli/go-gh/blob/trunk/pkg/auth/auth.go).
- 🟠 **Medium · New · S3 Poster, S4 C3. An ambient GHES token can change the unpinned author.** GitHub CLI gives both enterprise token variables precedence over the saved login. The base poster requires `as` when it observes a public token, and its owner-mode identity checks compare the returned login to the target repository owner. Those checks can agree under the wrong enterprise account when `as` is absent. The precedence is confirmed, and unintended posting is plausible in a shell with an enterprise token for a different account. Preserve the public behavior and define the enterprise behavior explicitly. Clear both enterprise token aliases when using the saved owner login, or require `as` and verify the chosen credential against the expected account on that host. STRIDE spoofing and repudiation. ASVS V6, V8, V13. [GitHub CLI environment](https://cli.github.com/manual/gh_help_environment).
- 🟠 **Medium · Updated · S3 gh and Git. The Git owner fallback extends to enterprise credentials.** At the base, the threat model accepts that a matching no-installation request can receive the owner’s public GitHub credential. The proposed host check limits which server the helper answers for. It places no repository permission bound on the owner credential that the helper can return on a matching GHES request. The design expands an accepted residual to enterprise accounts, plausibly exposing a broader identity where one is configured. Preserve the public fallback and default to refusal for GHES unless the owner approves that extension. STRIDE disclosure and elevation of privilege. ASVS V8, V9, V14. [Git credential contexts](https://git-scm.com/docs/gitcredentials).

**Trade-offs.** No finding exceeds a numeric cost limit. The GHES destination and the owner fallback extension require owner decisions under threat-model step 5.

**Not checked.** Live credentials, runtime behavior across harnesses and operating systems, and implementation details. This was a read-only spec review. I screened the remaining STRIDE categories and relevant ASVS chapters without a separate finding.

**Verdict.** Blocking.
```

+++

+++ data-lens: blocking

```text
## For the owner

The spec makes the enterprise hostname an explicit choice. Before approval, name who can receive enterprise credentials and private repository data, and require the tools to use the same trusted host throughout each operation. Two details matter before the first identity check. The tools must locate their settings independently of the command’s environment, and GitHub CLI must use the login saved for the selected server. Otherwise, the first request can already disclose a credential.

## Threat model

The base threat model places authenticated GitHub requests, Git traffic, and poster submissions under **What leaves the machine**. It accepts specific same-user access, owner fallback, and proxy residuals for the existing flows. The proposal adds enterprise servers as recipients and makes local configuration authoritative for choosing those recipients. That boundary needs an owner decision. Existing GitHub controls still limit app permissions and repository scope.

## Findings

| Item | Severity and state | Evidence and smallest fix |
|---|---|---|
| S2–S3 · GHES recipient | 🔴 high · new · confirmed boundary · certain when used | An enterprise operator and any explicitly trusted TLS terminator can receive signed app JWTs, installation tokens, host-bound owner credentials and private post or repository data. The base does not explicitly approve that recipient class. Record the owner’s approval and update the threat model with the exact configured issuer, permitted data flows, and TLS trust assumptions. Keep the signing key local. |
| S2 and S3 shared readers · Settings source | 🔴 high · new · confirmed base behavior, hypothesized disclosure · medium likelihood | Both base entry points use `os.homedir()`, which follows inherited `HOME` or `USERPROFILE`. Reusing it gives inherited state a route to substitute the configuration that selects the destination. Require a shared OS-account-derived home or trusted install path. Distinguish missing settings from present invalid or unreadable settings, and exercise an alternate inherited home with synthetic credentials. [Node.js OS API](https://nodejs.org/api/os.html#oshomedir) |
| S3 · Owner credential selection | 🔴 high · updated · confirmed base behavior, hypothesized disclosure · medium likelihood | Base `ownerEnv` preserves the token variables. GitHub CLI uses an inherited enterprise token ahead of stored credentials for a GHES target, so an explicit hostname alone does not bind the credential to its issuer. Cover owner attestation, refresh, poster reads, unpinned GHES posts and Git fallback with a shared host-bound credential contract. Clear inherited token and routing overrides before the first GHES owner call and use the stored login or helper credential for that exact HTTPS host. Preserve the deliberate public owner-mode token route and its `as` check. [GitHub CLI environment](https://cli.github.com/manual/gh_help_environment) |
| S3–C4 · Issuer continuity | 🔴 high · updated · hypothesis · low likelihood | Base mint reads the pin independently and can return a cached token before attestation. The proposed poster check covers a host change before minting, while Git fallback and cleanup have no equivalent operation-wide contract. Carry one validated issuer and app identity through request validation, cache access, mint, credential return and cleanup. Refuse an inconsistent pin before handing out a credential, and revoke only where issuer provenance is known. Exercise a pin change between stages and assert that neither a token nor owner fallback reaches the wrong host. |

## Red step and inventory

| Data | Stored or held | Authorized flow and reader | Leak point |
|---|---|---|---|
| App private key | Existing credential store and signer memory | Local signer only, under the base key-at-rest policy | Diagnostics, wrong key slot or an unauthorized export |
| Signed JWT and installation tokens | Process memory, token cache and scoped child environment | Base public GitHub flow. GHES issuer and its approved transport recipients are pending the new boundary decision | Wrong issuer, stale cache, cleanup, TLS interception or diagnostic output |
| Owner GitHub credential | gh login store, OS keyring, Git helper and child environment | Existing public owner reads and Git fallback. GHES adds the selected host’s owner reads, unpinned posts and matching Git fallback, pending approval | Ambient token precedence, redirected settings, wrong-host fallback or diagnostics |
| Identity, repository and post data | Pin, local post file, operation memory, destination repository and read-back | Base poster/GitHub flow. Transfers to the chosen enterprise instance are pending approval | Wrong host, private repository metadata in output, or an unauthorized recipient |
| Negative cache and read anchor | Existing credential store | Local selectors used to determine fallback or narrow a metadata read | Cross-host reuse can enable owner fallback or disclose the wrong private repository’s metadata |

**Checklist.** LINDDUN linking, identifying, non-repudiation and detecting arise from enterprise account, repository and action records. The approved recipient should be visible to the owner, with existing forget and revocation behavior preserved for intervention. Disclosure and compliance depend on limiting the send to that recipient. ASVS 5.0.0 V11–V14 and V16 map to local key storage, issuer-bound TLS, trusted settings, scoped cache isolation and redaction. C4 should use synthetic sentinel values to verify refusals and diagnostics without carrying live credentials. [OWASP ASVS](https://asvs.owasp.org/)

**Trade-offs.** Broad proxy hardening is already tracked as PACT-194 and reaches beyond this spec. For this change, record which TLS interception, if any, the owner includes in the GHES boundary.

**Not checked.** Live GHES behavior, harness integration and fixture execution await implementation. This was a read-only spec review.

**Verdict.** Blocking.
```

+++

Signed: cx-host-283
