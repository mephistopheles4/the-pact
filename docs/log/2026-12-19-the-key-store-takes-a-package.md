# The key store takes a package on Windows and Linux

PACT-322, the second ticket of PACT-315. `pact/tools/keystore.mjs` had a backend of its own for each OS: an encoded PowerShell script for Windows Credential Manager, `/usr/bin/security` for the macOS Keychain, and `secret-tool` for a Secret Service. Windows and Linux now go through `@napi-rs/keyring` 2.1.3, pinned in `pact/deps` with every platform's binary.

- **Windows** keeps each item's name, the target, and its raw bytes, so nothing moves. The package writes with Enterprise persistence, so a roaming profile, folder redirection or Credential Roaming copies a token off the machine. signet's and linear-app's setup say so in a `NOTE:` line, and the threat model lists it.
- **A Secret Service** keeps the old attributes and gains the package's names. The old name decides: a read copies it across and reads the copy back, refusing `store-migrate` with the old item untouched when the copy fails. A write goes to both names, and only `delete` removes an old-name item, so a rollback loses nothing.
- **The macOS Keychain** stays on `/usr/bin/security`. CI's probe found that reading through the package an item `security` had written waits on an access prompt. An item trusts the program that wrote it, and node changes with each upgrade.
- **`list` is gone** from the key store, since nothing called it.
- **The install's native check** lets in the binary at the root of each keyring platform package on an exact list, and nothing else.
- **CI's three required jobs** end with `npm audit signatures` on `pact/deps`, which checks each installed package's registry signature and, where one exists, its provenance attestation, each OS's keyring binary among them. It pins no signer repository and requires no provenance.
- **The guard** denies a shell command that names `.pact`, `@napi-rs` and `keyring` together, with `signet` and with `agent-identity`.
- **CI runs the real-store tests** on all three OSes, on throwaway items.

## Record

- PACT-322: the S9 probe results, the decisions and the Test record.
- PACT-315: spec V4.
