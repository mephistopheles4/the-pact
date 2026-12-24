#!/usr/bin/env node
// The command line for seam A, the static check (#155): runs the check in
// seam-a-core.mts on this process's arguments, prints its lines and sets the
// exit code. Nothing else lives here; seam-a-core.mts says what the check does.
import { check } from './seam-a-core.mts';

const report = check(process.argv.slice(2));
process.stdout.write(`${report.lines.join('\n')}\n`);
process.exitCode = report.failed ? 1 : 0;
