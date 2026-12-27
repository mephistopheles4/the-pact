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
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEPS_NEXT } from '../deps-load.mts';

/** The program's path in the installed package, or null when the package, or its program, is missing. */
function programPath() {
  try {
    const main = createRequire(new URL('../deps/package.json', import.meta.url)).resolve('@mephistopheles4/athanor');
    const program = join(dirname(main), '..', 'bin', 'athanor.mjs');
    return existsSync(program) ? program : null;
  } catch {
    return null;
  }
}

const program = programPath();
if (program) await import(pathToFileURL(program).href);
else {
  console.error(`REFUSED: athanor is not among the pact's installed packages.\n${DEPS_NEXT}`);
  process.exitCode = 125;
}
