# gh-app trusts only Node's bundled certificate authorities

Framed by [ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md): the guard catches mistakes and ordinary command shapes, not a session set on getting past it.

## Decision

- **gh-app refuses when Node's trust is widened.** Before any call that carries the app's JWT or a token, `gh-app.mjs` compares Node's default certificate authorities with its bundled set and refuses (`tls`) when they differ, whichever setting widened them: `NODE_EXTRA_CA_CERTS`, `--use-system-ca`, `NODE_USE_SYSTEM_CA` or OpenSSL's store. It refuses, too, when it can't read the sets.
- **It refuses any Node option, not the key-log switch by name.** A TLS key log lets a proxy read the JWT without widening trust. Node takes the switch in spellings a match on its words misses: quotes inside `NODE_OPTIONS`, a config file, a lower-case duplicate key. Other options can write a heap snapshot that holds the app's key. So gh-app refuses when any `NODE_OPTIONS` key, in any letter case, isn't empty, when Node was started with any option, and when `SSLKEYLOGFILE` is set. This is the shape [ADR 0032](0032-gate-modules-split-into-a-core-and-a-thin-wrapper.md) gives in-process callers. The credential helper's gitconfig line clears `NODE_OPTIONS`, as both shims do, so an owner's global one doesn't stop `git push`.
- **It refuses rather than pins.** Setting Node's trust to the bundled set (`tls.setDefaultCACertificates`) would also stop a proxy, but it misses the key log, and the owner would see a network failure they can't act on. A refusal names its reason.
- **The children lose `SSL_CERT_FILE` and `SSL_CERT_DIR`,** which point gh's trust at a file off Windows and macOS. The proxy variables stay: a proxy reads nothing without an authority the process trusts.
- **The install's refresh gets an allow-list** of the owner's variables, as every other child the install starts does.

## Why

Measured on Node 24 (PACT-194): a proxy given through `HTTPS_PROXY` with Node's proxy switch reads the `Authorization` header only when Node also trusts the proxy's authority, or writes its TLS keys to a file. The JWT mints a token for any installation, with every permission, for 540 seconds, and no other ordinary command shape sends it off the machine. Comparing the trust sets reads the effect of every widening setting tried, not its spelling.

## What it costs

- An owner behind a TLS-inspecting proxy, who trusts its authority through Node, can't use gh-app until they unset that setting for the call, or turn `agent-identity` off.
- An owner who runs the poster or status with `NODE_OPTIONS` set, or with a Node option, must clear it for that call, as the pact's other commands already do.
- The gitconfig every install compares changes once, at the next refresh.
- git's own TLS settings, and Git Credential Manager's calls, stay a Hardening note while the owner fallback stands, since `git credential fill` hands a session the same answer.
