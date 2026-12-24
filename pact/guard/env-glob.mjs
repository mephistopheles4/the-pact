// Codex's environment include test, shared by the guard (pact/guard/guard.mjs)
// and the install (gates/install-core.mts) so both read a Codex config alike.
// Imports nothing: it installs beside the guard in ~/.pact/guard/ and in the
// builder kit under ~/.pact/builder/pact/guard/.

/** Codex's include test: a glob with `*` and `?`, matched without regard to case. */
export const envGlob = (/** @type {string} */ pattern, /** @type {string} */ key) =>
  new RegExp(`^${pattern.split('').map(c => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('')}$`, 'i').test(key);
