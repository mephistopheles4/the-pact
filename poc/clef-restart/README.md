# Clef restart proof of concept

Clef runs a local model server. A supervisor manages it, and on macOS a keeper
sits between the supervisor and the server. If both management processes die,
the server can remain alive on its own. Clef calls that an orphan. The next
`clef ensure` takes the startup lock, checks again for a live supervisor, and
looks at the old server record before deciding whether to launch a replacement.

## The experiment

Can a replacement start while an old, recorded server is still alive? The
model has two `ensure` callers and one recorded orphan. It covers a loading
orphan that may become ready, startup lock acquisition and the second
supervisor check, sending a stop signal, process exit, and replacement
publication. It separates sending the signal from the process exiting.

The current model lets the caller drop the record and proceed on sending the
signal. The comparison model retains the record and waits for exit, with the
option to time out and leave the record for a later attempt. Both versions
retain the record and skip launch if the orphan is still loading at the
caller’s deadline. The model abstracts validated ownership and probes, a
healthy lock, and a replacement whose supervisor stays alive. Unrecorded
orphans, PID reuse, probe failures besides the loading timeout, and other
platforms are outside the experiment.

| TLC config | Expected and observed | Exit | Distinct states | Seconds |
| --- | --- | ---: | ---: | ---: |
| `clef.cfg` | `NoOverlappingServers` violated | 12 | 40 | 0.887 |
| `clef-wait.cfg` | `NoOverlappingServers` holds | 0 | 92 | 0.756 |
| `clef-reach.cfg` | `NoReplacement` violated, replacement reachable after exit | 12 | 61 | 0.723 |

TLC’s counterexample sends the signal and starts a replacement with the old
server still in the stopping state. The reachability run confirms that
waiting for exit still permits a successful replacement.

The implementation check calls the real `ensure` and `sweepServer` with
simulated signal, probe and PID behavior. It observed the signal, removal of
the old record, and selection of the replacement command while the simulated
old PID was still alive. The check stops before starting a process. This
establishes the decision order in Clef. Actual overlap on macOS has yet to be
observed. The existing ready-orphan fixture checks eventual exit after sweep
returns. [Decision code](../../claude/tools/clef.mjs#L1703)
[Existing test](../../gate/tests/clef-run.test.mjs#L1493)

## Real signal check

The focused check below gives the real sweep a disposable process. It waits
until that process has started, supplies simulated ready probe responses, and
lets Clef send its real stop signal. It records the process state as soon as the
sweep returns. In 20 runs under Athanor’s Linux container, all 20 processes had
exited and were waiting for their parent to collect their exit status. A visible
PID alone would have counted all 20 as still running. The check starts no
replacement, and the result does not establish what happens on macOS.

```powershell
athanor run -- node poc/clef-restart/check-signal.mjs
```

## Run locally

From the repository root, run the implementation check with Node.

```powershell
node poc/clef-restart/check-order.mjs
```

Use Java and the installed jar to run TLC from a temporary directory.

```powershell
$jar = [Environment]::GetEnvironmentVariable('PACT_TLC_JAR', 'User')
$scratch = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('clef-tlc-' + [guid]::NewGuid()))
Copy-Item poc/clef-restart/*.cfg,poc/clef-restart/*.tla $scratch.FullName
Push-Location $scratch.FullName
try {
    foreach ($case in 'clef', 'clef-wait', 'clef-reach') {
        java -XX:+UseParallelGC -cp $jar tlc2.TLC -deadlock -workers 1 -config "$case.cfg" clef
        "$case exit $LASTEXITCODE"
    }
} finally {
    Pop-Location
}
```

## What the experiment changed

The earlier lock fix stopped two callers from starting rival supervisors
using stale reads. This experiment surfaced a separate ordering question
inside the lock. The next implementation decision is whether Clef needs
confirmed exit or only the existing signal-and-sweep behavior. If confirmed
exit is required, keep the old record on timeout and test that Clef defers
replacement while the old process is still alive. Treat any change to PID
handling as its own design work.
