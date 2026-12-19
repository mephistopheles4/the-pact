# 2026-12-18 — Agent identity through gh-app-auth (`PACT-287`)

PACT-287. The pact's own GitHub App helper, `gh-app.mjs`, minted every agent app's tokens from a key the pact kept in three platforms' stores, and the guard read each command's text to tell which repo a write would reach. The work hands the key and the tokens to gh-app-auth, a `gh` extension pinned by digest, and keeps in the pact only config, checks and guards ([ADR 0216](../adr/0216-agent-identity-comes-from-gh-app-auth.md)). It was built in four stacked tickets.

## What changed

- **The install (T1).** With `agent-identity` on, the apply's identity step installs gh-app-auth at its pinned release through the owner's `gh`, hashes the binary against a sha256 per OS and architecture, and checks each provider's app against GitHub: as the owner for the app, its owner and its events, and through `exec` for its installation, on selected repositories or all of them. It then writes the pin, an agent gitconfig per provider (read back before it goes into place), the identity record `~/.pact/identity.json` and the harness's environment: `settings.json` `env` for Claude Code, `[shell_environment_policy.set]` for Codex, none for Antigravity. The dry run prints the owner's gh-app-auth setup per provider and refuses a harness environment with another `GH_APP_*` key. An upgrade removes `gh-app.mjs`, its shim, its recorded `gh` and its call log, and prints the steps to retire the old keys.
- **The guard (T2).** New identity rows for git config keys and sections, environment settings in every form the guard reads, `gh`'s `auth`, `extension`, `alias` and `config set` writes, gh-app-auth's keyring item and folder, and an allow-list of gh-app-auth subcommands. A state check before every call compares what the install wrote with what is there. Antigravity's `gh` and `git` pass only in their exact forms. The parser, the plain-text `.git` readers and the Antigravity rewrite are gone, and the Claude Code hook runs plain `node` again.
- **The poster and the rules (T3).** The poster runs gh-app-auth and `gh` by the absolute paths in the record's `programs`, reads the pin from its own `.pact` folder, and checks the provider's config before each post. A row denies setting `GH_CONFIG_DIR`, `GH_HOST` or a token key. The tracker-authors checker counts a pin only with a pinned provider's config. The rules text names the `exec` form and Antigravity's forms, and the review procedure's Posting says how to assign and run stacks while an app is pinned. `gh-app.mjs`, its tests and the CI keyring step are gone.
- **The docs (T4).** `docs/agent-identity.md`, `docs/poster-app.md`, the threat model's identity controls and residuals, the install guide, the agent docs and the identity page are rewritten for what holds now; ADR 0216 supersedes ADRs 0162, 0197 and 0202 and amends five more.

## What the build chose

- **The poster runs recorded paths, not `gh app-auth exec` by name,** so it runs only the binaries the install hashed and checked.
- **Every identity row follows the switch,** so turning `agent-identity` off leaves no identity row behind.
- **The identity page lists the four permissions the pact's steps use** (contents, pull requests and issues read and write, metadata read). The install takes whatever permissions the owner granted, and each token carries them all.

**Rolling back:** turn `agent-identity` off and apply at this change first, then check out the older commit and follow [Rolling back](../agent-identity.md#rolling-back); keep the old gh-app keys until the app has worked in every harness you use.

## Record

- The ticket: PACT-287 on Linear, with its four ticket plans.
- The [spec](https://linear.app/mephistopheles4/document/spec-agent-identity-through-gh-app-auth-pact-287-part-2-v2-0f41ad4d8fb3), a document on PACT-287.
- [T1 Test record](https://linear.app/mephistopheles4/issue/PACT-287#comment-6f729562), with its CI runs.
- [T2 Test record](https://linear.app/mephistopheles4/issue/PACT-287#comment-e3284829), with its CI runs.
- [T3 Test record](https://linear.app/mephistopheles4/issue/PACT-287#comment-645ee30b), with its CI runs.
