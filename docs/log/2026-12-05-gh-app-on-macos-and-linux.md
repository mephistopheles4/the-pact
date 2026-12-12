# 2026-12-05: the agent app on macOS, Linux and WSL (`PACT-37`)

`gh-app.mjs` set up and minted tokens on Windows only. It now keeps the app's key in each platform's secret store, so the `agent-identity` switch works on a Mac and on Linux and WSL too. Nothing changes on Windows.

- **The stores:** Credential Manager on Windows, as before; the Keychain on macOS, through `/usr/bin/security`; a Secret Service such as gnome-keyring on Linux and WSL, through `/usr/bin/secret-tool`. The key never goes in a program's arguments. [Spec 0024](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0024-gh-app-unix-stores.md) has the rest.
- **Where no Secret Service runs,** as on most WSL installs, setup refuses before it calls GitHub, or keeps the key in a folder only you can read, `~/.local/share/the-pact-gh-app/`, when you run it with `--store file`.
- **A Claude Code cloud session keeps no key:** setup refuses there, against accidents only; another cloud or remote Linux box isn't detected, which stands open for you.
- **The gate:** `gate.yml`'s `gate` job fetches the Secret Service programs after the suite and runs the real keyring test alone, before the type check; `gate/tests/workflow.test.mjs` holds that order. The athanor image installs the same programs. The real Keychain test runs on `gate-macos`.
- **For the owner:** the threat model's `What you install and CI run` now names those programs, taken from Ubuntu's archive unpinned; it stands as open until you answer. One run of yours on a Mac and in WSL, against GitHub, comes before merge.

**Rolling back:** run `forget` for each provider on a Mac or Linux box first, while the helper still knows those stores, then revert the merge. A key left behind can be removed by hand, as [agent identity](../agent-identity.md#where-the-key-is-kept) says. Nothing changes on GitHub.

## Record

- Issue: `PACT-37`
- Spec, its review round and the Test record: comments on `PACT-37`
