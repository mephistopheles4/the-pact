# 2027-01-01: no reason frees a test run with Docker up (`PACT-524`)

Sessions ran about fifty single test files straight on the owner's computer, each with a reason after the command, while Docker was up. The athanor hook took any reason.

- **With Docker answering,** the hook now refuses every call it holds, reason or not. Its text says how to run one test file through athanor, and sends what athanor can't run to CI.
- **With Docker down or missing,** nothing changes: a reason frees one test file.
- **What this stops:** a test that only Windows or macOS can show, and a run athanor can't finish, now go to CI. A longer form of a listed command is refused as well, such as `pnpm lint --fix` where `pnpm lint` is listed.
- **It takes effect** with the next install.

**Rolling back:** revert the merge and install.

## Record

- Issue: `PACT-524`, with the spec and the Test rounds.
