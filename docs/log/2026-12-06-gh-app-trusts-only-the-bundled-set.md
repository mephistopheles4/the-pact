# 2026-12-06: gh-app trusts only Node's bundled certificate authorities, and the refresh gets an allow-list (`PACT-194`, T7)

T5's threat model listed four routes through which a proxy reads a credential `gh-app.mjs` handles. Measured on Node 24, a proxy reads the `Authorization` header only when Node trusts its certificate authority, or writes its TLS keys to a file. The app's JWT mints a token for any installation, for 540 seconds, so that leg mattered most.

- **The trust check reads the effect.** `tlsUnsafe` compares `tls.getCACertificates('default')` with `'bundled'`, so every widening setting tried is caught (`NODE_EXTRA_CA_CERTS`, `--use-system-ca`, `NODE_USE_SYSTEM_CA`, OpenSSL's store, which shows as an empty default set). It fails closed when the sets can't be read. It replaces the three `NODE_TLS_REJECT_UNAUTHORIZED` checks, before the pin check, the key read and any fetch.
- **Any Node option, not the key-log switch's words.** The design round first refused `--tls-keylog` by name. The adversarial lens showed Node takes it in other spellings (quotes inside `NODE_OPTIONS`, a config file, a lower-case duplicate key) and that heap-snapshot options could write the key to a file. So the check refuses any non-empty `NODE_OPTIONS`, any command-line Node option and `SSLKEYLOGFILE`, reading every letter case of each key. The credential helper's gitconfig line clears `NODE_OPTIONS`, as the shims do, and status reads both forms of the line.
- **The children's trust.** `cleanEnv` drops `SSL_CERT_FILE` and `SSL_CERT_DIR`, which point gh's (Go's) trust at a file off Windows and macOS. The proxy variables stay.
- **The refresh's allow-list.** The install's refresh gets `KEEP`, the Windows store's and gh's folder keys, the Linux store's two keys and the proxy variables, not the owner's environment less a deny-list. Its network leg is gh's, not Node's, so on Windows it stops no measured route; it matches every other child the install starts.
- **Left as notes:** git's own TLS settings and Git Credential Manager's calls (no new reach while the owner fallback stands; PACT-193), and `coverage.mjs`'s own `fetch` (a follow-up).

**Rolling back:** revert the merge, then dry run and apply at the reverted head. The next refresh writes the old helper line back.

## Record

- Issue: `PACT-194`, T7 of the identity guard redesign
- Spec revs 1 to 3, both Design rounds, the lead's decisions and the Test records: comments on `PACT-194`
