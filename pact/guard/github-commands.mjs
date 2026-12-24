// The GitHub commands the pact teaches: the gh form, Antigravity's git form and the poster, each written once
// (PACT-378). The rules text (gates/render-core.mjs, gates/harness-render.mjs), the guard's checks and refusals
// (pact/guard/guard.mjs), and Codex's and Antigravity's allow rules (gates/install-core.mjs) all take them from here.
// Documents can't, so a test holds each copy to these.
// Imports nothing: it installs beside the guard in ~/.pact/guard/ and in the
// builder kit under ~/.pact/builder/pact/guard/.

/** @typedef {'poster' | 'gh' | 'git'} TaughtId */

const GH_EXEC = Object.freeze(['gh', 'app-auth', 'exec', '--repo']);
const REPO_PREFIX = 'github.com/';
const REPO_NAME_PATTERN = '[A-Za-z0-9._-]+';
const DASHES = '--';
const reEscape = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** git's subcommands that reach GitHub with the app's token, the only git that runs outside each sandbox. */
export const GIT_NETWORK = Object.freeze(['fetch', 'pull', 'push']);
/** Antigravity's git form's option (PACT-287 S3.D8), before the agent gitconfig's path. */
export const INCLUDE_FORM = 'include.path=';
export const POSTER_SCRIPT = 'poster.mjs';
/** A path the rules teach with no quotes around it. */
export const BARE_PATH_RE = /^[A-Za-z0-9_./:-]+$/;

/**
 * Each taught command, with the short name the chaining refusal prints.
 * @type {ReadonlyArray<Readonly<{ id: TaughtId, name: string }>>}
 */
export const TAUGHT = Object.freeze([
  Object.freeze({ id: 'poster', name: POSTER_SCRIPT }),
  Object.freeze({ id: 'gh', name: GH_EXEC.slice(0, 3).join(' ') }),
  Object.freeze({ id: 'git', name: `git ${GIT_NETWORK.join('/')}` }),
]);

// ------------------------------------------------------------ as text

/** The form gh runs as: gh-app-auth mints the app's token for that one call. Its `--` is quoted, or Codex on Windows can't match it to its rule (PACT-309). */
export const GH_FORM = `${GH_EXEC.join(' ')} ${REPO_PREFIX}<owner>/<repo> "${DASHES}" gh <args>`;
const gitStart = (/** @type {string} */ path) => `git -c "${INCLUDE_FORM}${path}"`;
/** The form git runs as in Antigravity, `path` being the agent gitconfig's. */
export const gitForm = (/** @type {string} */ path) => `${gitStart(path)} <args>`;
/** The poster, `path` being its own, quoted where the shell needs it. */
export const posterCommand = (/** @type {string} */ path) => `node ${path}`;

// ------------------------------------------------------------ as the guard matches them

const GH_REPO_RE = new RegExp(`^${reEscape(REPO_PREFIX)}[A-Za-z0-9-]+/${REPO_NAME_PATTERN}$`);
/**
 * Whether the words after gh are its form: app-auth exec with `--repo github.com/<owner>/<repo>`, then `--` and gh.
 * @param {string[]} words @param {(word: string) => string} programName
 */
export function isGhForm(words, programName) {
  const exec = GH_EXEC.slice(1);
  const at = exec.length;
  return exec.every((w, i) => words[i] === w) && GH_REPO_RE.test(words[at] ?? '') && words[at + 1] === DASHES && words.length > at + 2 && programName(words[at + 2]) === 'gh';
}

// ------------------------------------------------------------ as an allow rule's pattern

/** The start of Antigravity's gh grant, up to gh's own arguments. It takes the `--` bare too. */
export const ghGrantStart = (/** @type {string} */ owner) => `${reEscape(`${GH_EXEC.join(' ')} ${REPO_PREFIX}${owner}`)}/${REPO_NAME_PATTERN} (?:${DASHES}|"${DASHES}") gh `;
/** The start of Antigravity's git grant, up to the subcommand. */
export const gitGrantStart = (/** @type {string} */ path) => `${reEscape(gitStart(path))} `;
/**
 * The start of Antigravity's poster grant, up to its arguments: the path in straight single or double quotes, or
 * bare where the rules teach it bare (PACT-390).
 */
export const posterGrantStart = (/** @type {string} */ path) => {
  const forms = [...(BARE_PATH_RE.test(path) ? [path] : []), `'${path}'`, `"${path}"`];
  return `${reEscape(posterCommand(''))}(?:${forms.map(reEscape).join('|')}) `;
};

/** The words of Codex's gh prefix rule, and the command its rules file gives as one the rule matches. */
export const CODEX_GH_PREFIX = GH_EXEC;
export const CODEX_GH_MATCH = `${GH_EXEC.join(' ')} ${REPO_PREFIX}owner/repo ${DASHES} gh pr view 1`;
