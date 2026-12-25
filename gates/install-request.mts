// What was asked, and of which commit: the command line, the commit's tree and
// history, the gate's fingerprints, and what binds an apply to its dry run.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { KIT_EXTRA, RECORD_RELEASE_RE, formatPlain, outputLines, refuse, stops } from './install-core.mts';

// ------------------------------------------------------------ the command line

const FLAGS = new Set(['--apply', '--fetch']);
const VALUED = new Set(['--commit', '--rendered-hash', '--home', '--review-folder', '--project-folder', '--release']);
const PATH_OPTIONS = ['--home', '--review-folder', '--project-folder'];
const SAFE_PATH = /^[A-Za-z0-9 ._\-:\\/]+$/;
// A stable release tag (vX.Y.Z, major >= 1), the only kind --release takes.
const STABLE_RELEASE_RE = /^v([1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

/**
 * The command line, strictly (S4): known options only, spelled exactly, each
 * once, a value as the next word. Nothing is read from the environment. Option
 * names are shown cleaned; values never are.
 */
export function parseArgs(argv, platform) {
  const win = platform === 'win32';
  const given = new Map();
  const unread = [];
  for (let i = 0; i < argv.length; i++) {
    const w = argv[i];
    if (FLAGS.has(w) && !given.has(w)) given.set(w, true);
    else if (VALUED.has(w) && !given.has(w)) {
      if (i + 1 >= argv.length) refuse('args-no-value', `${w} needs a value after it.`);
      given.set(w, argv[++i]);
    } else unread.push(w);
  }
  if (unread.length) {
    const names = unread.filter(w => w.startsWith('-')).map(w => {
      // Only the part before an = is a name; a value typed after one is never shown (S4).
      const n = w.split('=')[0].replace(/[^A-Za-z0-9-]/g, '?');
      return n.length > 40 ? `${n.slice(0, 40)}...` : n;
    });
    const words = unread.length === 1 ? '1 word' : `${unread.length} words`;
    refuse('args-unread', `the command line holds ${words} the script does not read${names.length ? ` (${names.join(', ')})` : ''}. Check each option's spelling.`);
  }
  for (const opt of PATH_OPTIONS) {
    if (!given.has(opt)) continue;
    const v = given.get(opt);
    if (/^[\\/]{2}/.test(v)) refuse('path-network', `${opt} names a network or device path; give a full path on this machine.`);
    if (!(win ? /^[A-Za-z]:[\\/]/.test(v) : v.startsWith('/'))) {
      refuse('path-not-full', opt === '--home' ? '--home must be a full path, such as the default (your home folder). A hash goes after --rendered-hash.' : `${opt} must be a full path.`);
    }
    if (!SAFE_PATH.test(v) || (win && v.indexOf(':', 2) >= 0)) refuse('path-chars', `${opt} holds a character the install does not take in a path: only letters, digits, spaces and . _ - : \\ / are taken. Use a folder whose full path holds only those.`);
  }
  // The bootstrap names the release it cloned, so the record holds it.
  if (given.has('--release') && !STABLE_RELEASE_RE.test(given.get('--release'))) refuse('args-release', '--release takes a stable release tag, such as v1.1.0.');
  if (given.has('--review-folder') && given.has('--project-folder')) refuse('args-review-project', '--review-folder is for a home install; a project install writes no review output.');
  if (given.has('--apply') && given.has('--fetch')) refuse('args-fetch-apply', '--fetch is for the dry run: it lets npm fetch what its cache lacks.');
  if (given.has('--apply') && !given.has('--commit')) refuse('args-apply-commit', '--apply needs --commit with the full commit id the dry run printed.');
  return {
    apply: given.has('--apply'),
    fetch: given.has('--fetch'),
    commit: given.get('--commit') ?? null,
    renderedHash: given.has('--rendered-hash') ? given.get('--rendered-hash') : null,
    home: given.get('--home') ?? null,
    reviewFolder: given.get('--review-folder') ?? null,
    projectFolder: given.get('--project-folder') ?? null,
    release: given.get('--release') ?? null,
    paths: PATH_OPTIONS.filter(o => given.has(o)).map(o => [o, given.get(o)]),
  };
}

/**
 * The apply command a dry run prints, runnable as typed (S12): the dry run's
 * paths, single-quoted, then --apply --commit, and the hash when a
 * configuration applies. For a release (`from`), the script is the clone's own
 * by its full path, so the line runs from any folder, and the release goes with
 * it.
 */
export function applyLine(paths, commit, renderedHash, platform, from = null) {
  const win = platform === 'win32';
  // The script's path holds the home folder, which may hold a quote.
  const quoted = s => `'${s.replaceAll("'", win ? "''" : "'\\''")}'`;
  const script = from ? quoted(from.script) : 'gates/install.mjs';
  const head = `${win ? '$env:NODE_OPTIONS = $null;' : 'env -u NODE_OPTIONS'} node ${script}`;
  const opts = `${paths.map(([o, v]) => ` ${o} '${v}'`).join('')}${from ? ` --release ${from.release}` : ''}`;
  return `${head}${opts} --apply --commit ${commit}${renderedHash ? ` --rendered-hash ${renderedHash}` : ''}`;
}

// ------------------------------------------------------------ the commit's tree

/** True for a path the install stages: AGENTS.md, the KIT_EXTRA files, builder/, pact/ (the pact's tools in pact/tools/ among it, #280), harnesses/, and gates/ but its tests. */
export const isStaged = rel => rel === 'AGENTS.md' || KIT_EXTRA.includes(rel) || (/^(builder|pact|gates|harnesses)\//.test(rel) && !/^gates\/((tests|mdlint|testlint|typecheck)\/|package(-lock)?\.json$)/.test(rel));

/**
 * The commit's tree from `ls-tree -r -z` bytes (S6, G7), checked again from
 * committed code: every record well-formed, and every staged path a plain
 * file with safe segments, no two differing only in case. Returns the staged
 * paths and their blob ids, in listed order.
 */
export function parseTree(bytes) {
  const staged = new Map();
  const folded = new Set();
  for (const rec of Buffer.from(bytes).toString('utf8').split('\0')) {
    if (rec === '') continue;
    const m = /^(\d{6}) (\w+) ([0-9a-f]{40})\t([\s\S]+)$/.exec(rec);
    if (!m) refuse('tree-record', 'git listed the commit in a form the install does not read.');
    const [, mode, type, id, rel] = m;
    if (!isStaged(rel)) continue;
    const shownRel = rel.replace(/[^A-Za-z0-9._/-]/g, '?');
    if (mode !== '100644' || type !== 'blob') refuse('tree-mode', `the commit holds ${shownRel} with file mode ${mode}; only plain files (100644) are installed.`);
    for (const seg of rel.split('/')) if (!/^[A-Za-z0-9._-]+$/.test(seg) || seg === '.' || seg === '..') refuse('tree-segment', `the commit holds a path with unsafe characters: ${shownRel}.`);
    if (folded.has(rel.toLowerCase())) refuse('tree-case', `the commit holds two paths that differ only in case: ${shownRel}.`);
    folded.add(rel.toLowerCase());
    staged.set(rel, id);
  }
  return staged;
}

/** A blob's bytes against its id: the stage holds exactly the commit's bytes (S6, G9). */
export function checkStagedBlob(rel, id, actualId) {
  if (actualId !== id) refuse('stage-blob', `the bytes staged for ${rel.replace(/[^A-Za-z0-9._/-]/g, '?')} are not its blob.`);
}

// ------------------------------------------------------------ the checkout behind the last install (#407)

/**
 * The bootstrap's `git rev-list <commit>`, as a Set: each line 40 lower-case
 * hex, one trailing empty line allowed, and the commit itself listed, since
 * rev-list always lists its start. Its refusals name nothing from the file.
 */
export function parseReachable(bytes, commit) {
  const lines = Buffer.from(bytes).toString('latin1').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  if (!lines.includes(commit) || !lines.every(l => /^[0-9a-f]{40}$/.test(l))) refuse('reachable-malformed', "the install bootstrap's list of this commit's history is not in the form it writes.");
  return new Set(lines);
}

/**
 * The fixed machine-readable line a home dry run prints right before the
 * "Dry run only." footer, so the bootstrap knows whether to offer an
 * interactive TTY apply prompt without scraping human-readable warning text.
 */
export function dryRunPromptLine({ stops, warnings, securityDefaults, identity }: { stops: string[], warnings: number, securityDefaults: boolean, identity: boolean }): string {
  const sorted = [...new Set(stops)].sort();
  const tail = `warnings: ${warnings}, security-defaults: ${securityDefaults ? 'yes' : 'no'}, identity: ${identity ? 'yes' : 'no'}`;
  return sorted.length === 0 ? `Prompt: ready (${tail})` : `Prompt: skip (${sorted.join(', ')}; ${tail})`;
}

/**
 * The warning that this install is behind the last one, or null.
 * A checkout (`release` null) is checked against the last install's
 * commit: none with no record, at that commit, or when it is in this commit's
 * history, compared lower-cased. A release is compared by number with the
 * recorded one, since its clone holds no history; after a checkout install at
 * another commit it can only say so. Only a commit id or a release tag is
 * printed; anything else in the record shows as fixed words (S5).
 */
export function behindLine(recordCommit, commit, reachable, release = null, recordRelease = null) {
  if (recordCommit === null) return null;
  const last = recordCommit.toLowerCase();
  if (release !== null && recordRelease !== null) {
    // By number: major, minor, patch, then every -rc below every -beta below the stable release, then k.
    const rank = tag => {
      const m = RECORD_RELEASE_RE.exec(tag);
      return [Number(m[1]), Number(m[2]), Number(m[3]), { rc: 0, beta: 1 }[m[4]] ?? 2, Number(m[5] ?? 0)];
    };
    const [a, b] = [rank(release), rank(recordRelease)];
    const i = a.findIndex((v, at) => v !== b[at]);
    return i >= 0 && a[i] < b[i] ? `WARN: the release ${release} is lower than the last install's ${recordRelease}: this install is behind the last install, and installing rolls the pact back.` : null;
  }
  if (last === commit || reachable.has(last)) return null;
  const named = /^[0-9a-f]{40}$/.test(last) ? ` ${last}` : ', a commit id the install does not read,';
  if (release !== null) return `WARN: the last install came from a checkout at commit${named} and a release clone holds no history, so the install can't tell whether ${release} is older. Check that the release holds that commit before you apply.`;
  return `WARN: the last install's commit${named} is not in this checkout's history: this checkout is behind it or on another line. Installing may roll the pact back; fast-forward the checkout first, unless you mean to.`;
}

// ------------------------------------------------------------ the gate's fingerprints

/**
 * The gate block (S6, G11): every gate file but the tests, against the
 * record's.
 */
export function gateBlock(gateNow, recordGate) {
  const then = new Map<string, any>(recordGate);
  let lines;
  if (!then.size) lines = ['Gate: no gate recorded at the last install'];
  else {
    const added = [];
    const changed = [];
    const removed = [];
    for (const [k, v] of gateNow) {
      if (!then.has(k)) added.push(k);
      else if (then.get(k).toLowerCase() !== v.toLowerCase()) changed.push(k);
    }
    for (const k of then.keys()) if (!gateNow.has(k)) removed.push(k);
    const order = [];
    for (const k of gateNow.keys()) order.push(added.includes(k) ? `  added ${k}` : changed.includes(k) ? `  changed ${k}` : null);
    const changes = [...order.filter(Boolean), ...removed.map(k => `  removed ${formatPlain(k)}`)];
    lines = changes.length ? ['Gate: CHANGED since the last install', ...changes] : ['Gate: unchanged since the last install'];
  }
  return lines;
}

// ------------------------------------------------------------ binding and apply

/** A hash or commit given is always compared, dry run or --apply (S6, H1). */
export function checkBinding(opts, rulesHash, commit) {
  // `rulesHash` is the home install's bound hash (boundHash), or a project's rules file hash.
  if (opts.renderedHash !== null && opts.renderedHash !== rulesHash) {
    refuse('hash-mismatch', 'the hash given with --rendered-hash is not the full hash of the rules this run rendered: the configuration or the commit changed since the dry run, or the hash was cut short or mistyped.');
  }
  if (opts.commit !== null && opts.commit !== commit) refuse('commit-mismatch', 'the commit given with --commit is not the commit HEAD names now: the clone changed since the dry run, or the id was cut short or mistyped.');
}

/** --apply's own refusals (S6, X1), in order. */
export function checkApply({ configApplies, hashGiven, drift, dirty, settingsObject, unrecorded = [] }) {
  if (configApplies && !hashGiven) refuse('apply-needs-hash', 'a configuration applies, so --apply needs the full rendered hash the dry run showed, given with --rendered-hash.');
  if (drift) refuse('apply-drift', 'installed files or settings entries changed since the last install. Whether to keep or replace those edits is the owner\'s decision; docs/install.md says how.');
  if (unrecorded.length) refuse('unrecorded-target', `${unrecorded.map(formatPlain).join(', ')} already exists and the install record does not list it. The pact owns the whole rules file: move your own text into your configuration and the file out of the way. After an install from before ~/.pact, follow the one-time removal in docs/install.md.`);
  if (dirty) refuse('apply-dirty', 'the working tree is not clean.');
  if (!settingsObject) refuse('apply-settings', "settings.json is not a strict JSON object, so the pact's guard cannot be merged into it; fix the file first.");
}

// ------------------------------------------------------------ the runner's own arguments and the review's lines

/** The review module's lines (S6, V1): exactly the hashes this run rendered, then RESULT: pass. */
export function checkReviewLines(report, rulesHash, diffHash, workHash = null) {
  const lines = outputLines(report.lines);
  const want = `REVIEW ${rulesHash} ${diffHash}${workHash === null ? '' : ` ${workHash}`}`;
  if (report.failed || lines.length !== 2 || lines[1] !== 'RESULT: pass' || lines[0] !== want) stops.reviewFailed();
}

/** The runner's own command line from the bootstrap: work folder, commit, dirty count, then the words as typed. */
export function parseRunnerArgs(argv) {
  const [work, commit, dirty, sep] = argv;
  if (argv.length < 4 || sep !== '--' || !/^[0-9a-f]{40}$/.test(commit) || !/^(0|[1-9][0-9]{0,8})$/.test(dirty)) stops.runArgs();
  return { work, commit, dirty: Number(dirty), words: argv.slice(4) };
}

/** The runner's work folder (S3): directly in the temp folder, named pact-install-*, holding the runner's own stage. */
export function checkWorkFolder({ parentReal, tmpReal, name, hasGit, runnerReal, expectedRunnerReal, fold }) {
  const eq = (a, b) => (fold ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!eq(parentReal, tmpReal) || !/^pact-install-[A-Za-z0-9]+$/.test(name) || hasGit || !eq(runnerReal, expectedRunnerReal)) {
    refuse('run-work-folder', 'the install runner runs only from the stage the bootstrap made: run node gates/install.mjs.');
  }
}
