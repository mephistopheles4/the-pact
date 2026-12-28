#!/usr/bin/env node
// athanor: starts the copy of athanor in the pact's own packages, so a session
// can queue a repo's tests in Docker. Arguments, output and the exit code are
// athanor's own. What it is for, and what it is not: docs/athanor.md.
//
//   node athanor.mjs run <command>
//
// The package exports its library and not its program, so the program is
// started by its path in the package. With no package it refuses with 125,
// the code athanor itself uses when it can't run a test.

import { existsSync } from 'node:fs';
import { DEPS_NEXT } from '../deps-load.mts';

if (existsSync(new URL('../deps/node_modules/@mephistopheles4/athanor/bin/athanor.mjs', import.meta.url))) {
  // @ts-expect-error: the package has no types for its program.
  await import('../deps/node_modules/@mephistopheles4/athanor/bin/athanor.mjs');
} else {
  console.error(`REFUSED: athanor is not among the pact's installed packages.\n${DEPS_NEXT}`);
  process.exitCode = 125;
}
