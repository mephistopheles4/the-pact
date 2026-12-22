# Every workflow stage is work the agent carries out

PACT-377. The owner said a stage the agent can't execute means the workflow failed.

- Deploy, Publish and Ship say what the agent prepares, that the go-ahead is the owner's, and what the agent then does. No new stop: the Checkpoints rule still decides how a session treats the go-ahead.
- `augur` loses `disable-model-invocation`. The four Level 3 and Ultra Code presets check at Plan whether a run is due.
- The documentation steps in Level 3 Full, Ultra Code and Website move to Build, before `banish` where it is, so Test evidence covers their edits.
- A gate test fails when a shipped preset or playbook has a stage naming a command the agent can't start.
- An installed configuration gets the change at the next install. A saved Scriptorium file needs rebuilding with `/pact:scriptorium`.

## Record

- Issue: PACT-377, with the owner's words and the spec.
- Spec rounds: comments `e6453779` and `b7805d83`. Test round 1, with the probes: comment `d8e62df6`. Test round 2, the security pair: comment `6eaf901d`.
