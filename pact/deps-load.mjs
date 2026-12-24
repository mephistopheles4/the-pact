// deps-load.mjs (PACT-297): the one loader for the pact's npm packages. Every
// gate module, tool and hook that imports a package imports it through here.
//
// It resolves with Node's own require, rooted at the first manifest found:
//   ./deps/package.json      beside this file: pact/ in a clone or the stage
//                            (pact/deps), ~/.pact/ when installed (~/.pact/deps)
//   ../../deps/package.json  the builder kit's copy at ~/.pact/builder/pact/,
//                            whose packages are ~/.pact/deps
// A bare package name only: a relative or absolute specifier is refused, so
// no caller can load a file through it. A load that fails throws DepsMissing,
// whose `next` is the NEXT: line; no message names a path.
//
// Node 24.15 or later, ESM, node: built-ins only: it is what loads the packages.

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOTS = Object.freeze(['./deps/package.json', '../../deps/package.json']);
const NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)*$/;

export const DEPS_NEXT =
  "NEXT: in a clone, run npm ci --prefix pact/deps --ignore-scripts at the repo root; installed, run the pact's install dry run, then its apply line, which puts the packages in ~/.pact/deps. Then run again.";

/** A package that would not load: `next` is the NEXT: line to print after the refusal. */
export class DepsMissing extends Error {
  constructor(/** @type {string} */ why) {
    super(why);
    this.name = 'DepsMissing';
    this.next = DEPS_NEXT;
  }
}

/** @type {Map<string, any>} */
const loaded = new Map();

/**
 * The package `name`, loaded once, from the first deps folder found.
 * @param {string} name a bare package name, such as `yaml` or `@scope/pkg`
 * @returns {any}
 */
export function depsRequire(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name) || name.split('/').some(s => s === '.' || s === '..')) {
    throw new TypeError('depsRequire takes a bare package name, never a relative or absolute path');
  }
  if (loaded.has(name)) return loaded.get(name);
  const manifest = ROOTS.map(rel => fileURLToPath(new URL(rel, import.meta.url))).find(f => existsSync(f));
  if (manifest === undefined) throw new DepsMissing("the pact's npm packages are not installed: no deps folder was found");
  let lib;
  try {
    lib = createRequire(manifest)(name);
  } catch {
    throw new DepsMissing(`the pact's npm package ${name} would not load from its deps folder`);
  }
  loaded.set(name, lib);
  return lib;
}
