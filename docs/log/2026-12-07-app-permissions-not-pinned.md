# 2026-12-07: the pin no longer compares the app's permissions (`PACT-225`)

The owner gave his Claude app Actions write. gh-app's pin check required the app's permissions to equal `CLAIM_PERMISSIONS` exactly, so every session's GitHub call was refused with `pin/check`. Setup refused to re-pin the app for the same reason (`app`), so new keys didn't help.

- **gh-app.** The pin check and setup still check the app's id and owner, that it subscribes to no event, the bot and the owner. They no longer compare the app's permissions. Each mint still asks GitHub for its own set, and GitHub grants nothing the app lacks, so a session's token reach doesn't change.
- **The author checker** (`gate/tracker-authors-core.mjs`) had the same comparison, so it dropped the app and counted its pull requests as outsiders' code. It no longer compares permissions, and its copy `APP_PERMISSIONS` is gone.
- **What it costs.** A wider app no longer stops anything. Someone holding the app's key, or the proxy route that reads the app's signed token, can reach whatever the owner grants the app. `threat-model.md`'s "Pin verification" now says so. The security pair found no path in scope that a control fails to stop.
- **Docs.** `poster-app.md` and `threat-model.md` say what the pin check compares now.

## Record

- Issue: `PACT-225`. The lens reports are comments on it.
- Pull requests: #811, the stopgap that raised the gh set to `actions: write` so sessions can re-run CI, and #812, this change. `agent-identity.md` and `threat-model.md` now say that `gh run` and `gh workflow` writes go out as the app.
- Notes for the owner, not built: a `status` note that names the permissions the app holds beyond the gh set (Hardening; its attacker is out of scope).
