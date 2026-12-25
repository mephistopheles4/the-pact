// Codex's environment include test, shared by the guard (pact/guard/guard.mts)
// and the install (gates/install-codex.mts) so both read a Codex config alike.
// Imports nothing: it installs beside the guard in ~/.pact/guard/ and in the
// builder kit under ~/.pact/builder/pact/guard/.

/** Codex's include test: a glob with `*` and `?`, matched without regard to case. */
export const envGlob = (pattern: string, key: string) =>
  new RegExp(`^${pattern.split('').map(c => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('')}$`, 'i').test(key);
