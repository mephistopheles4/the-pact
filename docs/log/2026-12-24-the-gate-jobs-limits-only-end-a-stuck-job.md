# The gate jobs' time limits only end a stuck job

PACT-460. Since PACT-329, each job's limit in `.github/workflows/gate.yml` was a budget: 1.5 times its slowest sampled run, so that a slowdown would be cancelled and seen. On 2026-12-24 it cancelled four `gate-node26` runs and one `gate-windows` run in which no test had failed. The owner asked why the limits were set that way, and chose roomy ones.

- **The rule now.** A roomy round number, well above any healthy run and well below GitHub's 6 hours: 60 minutes for `gate-windows`, 30 for `gate`, `gate-macos` and `gate-node26`. `audit` keeps 2, and the tests' own limits stay as they were.
- **What it gives up.** A job that slows down is no longer cancelled, so nothing in CI points a slowdown out.
- **What stays.** A job that hits its limit is filed on the tracker before the re-run, so a green re-run can't hide it.
- **Where it is written.** The top of the workflow file, ADR 0095 and `docs/agents/gate-tests.md`. No measured time is in them, so none goes stale.

## Record

- PACT-460 (Linear): the owner's decision, the timings and the review rounds.
