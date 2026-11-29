# PACT-140 cleaner proof of concept

This local model covers one `remove` attempt against either of two worktrees.
Each worktree has one session with a fixed cwd. The cleaner starts with a
snapshot of the finished target session and can interleave its yes check,
reread, stop, wait, unlock, removal, relock and branch deletion with session
changes. The status file and original PID can clear independently.

The model assumes no session starts in the target after the wait. It bounds
identity changes to one change of the observed pair, abstracts timeouts and
command outcomes, and leaves the override path and filesystem path semantics
out of scope.

## Run locally

Use an installed Java and the jar at `PACT_TLC_JAR` with the
[TLC command-line tool](https://github.com/tlaplus/tlaplus#use).
In a new PowerShell session from the repository root, copy the model to a
temporary directory so TLC's state files stay outside the worktree.

```powershell
$jar = [Environment]::GetEnvironmentVariable('PACT_TLC_JAR', 'User')
$dir = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('pact-tlc-' + [guid]::NewGuid()))
Copy-Item poc/tla/*.cfg,poc/tla/*.tla $dir.FullName
Push-Location $dir.FullName
try {
    foreach ($case in 'cleaner', 'cleaner-broken', 'cleaner-window', 'cleaner-reach') {
        java -XX:+UseParallelGC -cp $jar tlc2.TLC -deadlock -workers 1 -config "$case.cfg" cleaner
        "$case exit $LASTEXITCODE"
    }
} finally {
    Pop-Location
}
```

## Results

One worker on Windows with Temurin 25.0.5.1 and tla2tools 1.7.4. Wall time includes
Java startup. Counterexample runs stop at the first violation.

| Configuration | Expected and observed | Exit | Generated | Distinct | Seconds |
| --- | --- | ---: | ---: | ---: | ---: |
| `cleaner.cfg` | P1–P4 hold, queue exhausted | 0 | 52,344 | 12,800 | 0.948 |
| `cleaner-broken.cfg` | P1 `NoRemoveWhileHeld` violated | 12 | 1,127 | 500 | 0.729 |
| `cleaner-window.cfg` | W1 `NoStopOfLive` violated | 12 | 1,046 | 450 | 0.814 |
| `cleaner-reach.cfg` | `NoneRemoved` violated, successful removal reachable | 12 | 13,644 | 3,906 | 0.802 |

The broken config skips the reread and wait, then removes a folder while the
session is stopping. W1 uses the normal sequence. The second read sees the same
finished session, the session goes live, and the stop reaches it. The reachability
trace clears both the status file and PID before removing the folder.

Temporary mutations also made TLC reject P2 for skipping the reread, P3 for
attempting branch deletion after Git success with the folder still present, and
P4 for suppressing the report after a failed relock.

## Calibration

Writing the model through the first full run took about two minutes, after
reading the ticket, tracing the code and checking the toolchain. TLC reproduced
the W1 gap that the draft anticipated. Modeling Git's return code and actual
folder presence separately made it possible to check the branch decision when
Git reports success but the folder remains. The cleaner already has a fixture for
that case. The successful-relock fixture covers restoration of the exact reason.
The model also exercised the failure report, which has no identified yes-path
fixture.

| Invariant | Existing cleaner test |
| --- | --- |
| P1 `NoRemoveWhileHeld` | [PACT-80 C2/C9 and wait failure cases](../../gate/tests/cleaner.test.mjs#L2176) |
| P2 `StopAfterSameRead` | [PACT-80 C5 changes before the reread](../../gate/tests/cleaner.test.mjs#L2301) |
| P3 `BranchAfterFolder` | [Git reports success but the folder remains](../../gate/tests/cleaner.test.mjs#L769) |
| P4 `LockPutBack` | [Git refuses and the original lock reason is restored](../../gate/tests/cleaner.test.mjs#L1215) |

Promote this one model through spec 0015 if the owner wants ongoing coverage.
The bounded runs are cheap and the model makes the W1 interleaving reproducible.
Promotion still needs the CI security review, an allow-list decision and
approval of the CI toolchain pins. The owner decision on W1 and the Linear
posting identity remain open.
