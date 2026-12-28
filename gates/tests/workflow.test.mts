// The commit-time layer's lockdown (#153, S11): the gate workflow reads the
// repo with a read-only token, holds no secret, never runs on
// pull_request_target, pins every action to a full commit SHA, leaves no
// token in the checkout, uploads nothing, and runs the dry run and the full
// tier, install tests included (#303), on the Node floor, and once on Node 26 (PACT-102). Every other workflow file keeps the same lockdown,
// and none may define a job named gate, the required check's name (#166). It
// reads the files' text; it can't see what GitHub does with them, which the
// S15 CI probe records.
//
// The weekly audit (PACT-363) holds issues: write in the one job that tells
// the owner, and is held to one exact value.
//
// The CodeQL workflow (#239, #244) may ask for more: it uploads code-scanning
// results, so its one job holds security-events: write. The Claude
// workflow may too: its job holds id-token: write, to trade
// GitHub's OIDC token for an Anthropic token, and holds no secret. Each of the
// two is held to an exact allow-list instead of the common lockdown. The
// CodeQL configuration leaves the gate's test files out of the scan, which is safe
// only while nothing outside gates/tests/ loads a file inside it; the premise
// test below checks that. Each check keeps its passing case on the real
// files; their planted bad cases were cut (PACT-114, decision 197), but for
// the review workflow's refusal, a check family #686 added, and the secret,
// environment and #-line rules PACT-105 added.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { BASH } from './page-save.mts';
import { tokens } from './text.mts';
import { REPO, skipUnlessLinuxCi } from './text.mts';

const WORKFLOWS = join(REPO, '.github', 'workflows');
const WORKFLOW = join(WORKFLOWS, 'gate.yml');
const CODEQL = join(WORKFLOWS, 'codeql.yml');
const codeOf = src => src.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
// codeOf drops such a line even inside a script block, where GitHub still fills in an expression.
const HIDDEN = /^\s*#.*\$\{\{/m;
const HIDES = 'holds an expression on a line that starts with #';

/** Where any workflow file breaks the lockdown every workflow keeps, as plain sentences; empty when it keeps it. */
function commonProblems(src) {
  const code = codeOf(src);
  const out = [];
  if (/pull_request_target|workflow_run/.test(code)) out.push('runs on a trigger that holds secrets or a write token');
  const perms = /^permissions:\n((?:[ \t]+.+\n)+)/m.exec(`${code}\n`);
  if (!perms || perms[1].trim() !== 'contents: read' || (code.match(/^\s*permissions:/gm) ?? []).length !== 1) out.push('asks for more than read access to the contents');
  // Any form of a secret read, in any case, and no environment, which could hold a secret.
  if (/\bsecrets\b|\$\{\{\s*github\.token|GITHUB_TOKEN/i.test(code)) out.push('reads a secret or the token');
  if (/(?:^\s*(?:- )?|[{,]\s*)['"]?environment['"]?\s*:/im.test(code)) out.push('names a deployment environment');
  if (HIDDEN.test(src)) out.push(HIDES);
  for (const m of code.matchAll(/uses:\s*(\S+)/g)) if (!/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/.test(m[1])) out.push(`uses ${m[1]}, not pinned to a full commit SHA`);
  // #351: every checkout step, not only the first.
  const checkouts = [...`${code}\n`.matchAll(/uses: actions\/checkout@[0-9a-f]{40}[^\n]*\n((?: {8,}.+\n)*)/g)];
  if (checkouts.length !== (code.match(/uses: actions\/checkout@/g) ?? []).length || checkouts.some(c => !/persist-credentials: false/.test(c[1]))) out.push('leaves the token in the checkout');
  if (/upload-artifact|actions\/cache/.test(code)) out.push('uploads or caches the workspace');
  return out;
}

// #351 (#348 S4.1): the gate workflow's two jobs, the runner each is pinned to, and its full-tier line; the Windows run checks its skips against a committed list (q2).
const FULL = 'env -u NODE_OPTIONS node gates/tests/run.mjs full';
const DRY_RUN = 'env -u NODE_OPTIONS node gates/install.mjs --home "$RUNNER_TEMP/pact-home"';
const DRY_STEP = `mkdir -p "$RUNNER_TEMP/pact-home/.claude"\n${DRY_RUN}\n`;
// The Windows step also plants a real Claude folder with a plain subfolder in the runner's home, as the Linux container's image does, so the installer's real-folder guards run (q11).
const REAL_DRY_STEP = `mkdir -p "$RUNNER_TEMP/pact-home/.claude"\nmkdir -p "$HOME/.claude/agents"\n${DRY_RUN}\n`;
// PACT-462: the Windows job's temp folder sits under RUNNER_TEMP, on the checkout's drive, in the dry run and the suite, and each prints it.
const WINDOWS_TEMP = `mkdir -p "$RUNNER_TEMP/pact-temp"\nexport TEMP="$(cygpath -w "$RUNNER_TEMP/pact-temp")" TMP="$(cygpath -w "$RUNNER_TEMP/pact-temp")"\nenv -u NODE_OPTIONS node -p "'temp folder: ' + os.tmpdir()"\n`;
// PACT-82: the macOS job also runs the pinned server once (--device none --version) through .github/scripts/clef-smoke.mts, so a Mac run shows the real server starting.
const SMOKE = 'env -u NODE_OPTIONS node .github/scripts/clef-smoke.mts';
// PACT-395: one fetch brings the packages of the three checks (the type check, the Markdown lint and the test-hygiene lint), in the one job that was already required and after the suite, so they are not on disk while the dry run and the suite run.
const CHECKS_FETCH = 'env -u NODE_OPTIONS npm ci --prefix gates --ignore-scripts --no-bin-links --no-audit --no-fund';
const TYPECHECK = 'env -u NODE_OPTIONS node gates/typecheck/check.mts';
// PACT-322, D8: the three required jobs end with npm's own signature and provenance check of the pact's packages.
const SIGS = 'env -u NODE_OPTIONS npm audit signatures --prefix pact/deps';
// PACT-316 and PACT-319: neither lint ever fixes.
const MDLINT = 'env -u NODE_OPTIONS node gates/mdlint/check.mts';
const TESTLINT = 'env -u NODE_OPTIONS node gates/testlint/check.mts';
// PACT-316: the table-of-contents check runs after the suite and before the fetch.
const TOC = 'env -u NODE_OPTIONS node docs/toc.mjs --check';
// PACT-488: the site's unit tests, with nothing installed for them. Node's test runner passes when it finds no test file, so the step looks for one itself and fails.
const SITE_TESTS = `if [ -z "$(git ls-files 'site/*.test.*')" ]; then echo "The site has no test file."; echo "NEXT: put its tests back under site/, named *.test.js or *.test.mts."; exit 1; fi\nenv -u NODE_OPTIONS node --test 'site/**/*.test.*'\n`;
// PACT-290: every gate job installs the pact's own packages (pact/deps) before the dry run, which reads them from npm's cache, and the suite, which needs them. No script runs and no bin is linked.
const DEPS = 'env -u NODE_OPTIONS npm ci --prefix pact/deps --ignore-scripts --no-bin-links --no-audit --no-fund';
// PACT-290, the owner's ask: the audit gate is a job of its own, so an advisory is reported once, not once per job; it reads every lockfile and installs nothing.
const AUDIT = 'env -u NODE_OPTIONS node gates/audit.mts';
const JOB_IDS = 'holds other jobs than audit, gate, gate-macos, gate-windows and gate-node26';
// PACT-322: the three required jobs run the key store's real-backend tests, which PACT_KEYRING_TESTS=1 turns on; on Linux the
// suite runs under a D-Bus session with gnome-keyring unlocked, since the runner has no desktop session.
const KEYRING_ENV = { PACT_KEYRING_TESTS: '1' };
const LINUX_FULL = `fetch() { sudo timeout -k 5 45 apt-get -qq "$@" || sudo timeout -k 5 45 apt-get -qq "$@"; }\nfetch update\nfetch install -y --no-install-recommends --download-only gnome-keyring libsecret-tools\nsudo apt-get install -y -qq --no-install-recommends --no-download gnome-keyring libsecret-tools\ndbus-run-session -- bash -c 'printf pact-ci | gnome-keyring-daemon --replace --daemonize --unlock > /dev/null && ${FULL}'\n`;
// Each job's id, runner, Node version, full-tier line, dry-run step, the steps after the full tier (a run line, or { run, env }) and the full tier's env.
const GATE_JOBS: [string, string, string, string, string, any[], any][] = [
  ['gate', 'ubuntu-24.04', '24', LINUX_FULL, DRY_STEP, [TOC, SITE_TESTS, CHECKS_FETCH, TYPECHECK, MDLINT, TESTLINT, SIGS], KEYRING_ENV],
  // The macOS arm64 job plants the real Claude folder as Windows does, a tightening of the dry run, with its skips checked against its own committed list.
  ['gate-macos', 'macos-15', '24', `${FULL} --skips gates/tests/macos-skips.txt`, REAL_DRY_STEP, [SMOKE, SIGS], KEYRING_ENV],
  ['gate-windows', 'windows-2025', '24', `${WINDOWS_TEMP}${FULL} --skips gates/tests/windows-skips.txt\n`, `${WINDOWS_TEMP}${REAL_DRY_STEP}`, [SIGS], KEYRING_ENV],
  // PACT-102: one job on Node 26, on Linux, beside the three on Node 24.
  ['gate-node26', 'ubuntu-24.04', '26', FULL, DRY_STEP, [], null],
];
// Pull requests share a group per ref, so a newer push cancels the older run; each push to main has a group of its own commit.
const CANCELS = 'does not hold the concurrency group that cancels an older run only on a pull request';
const CONCURRENCY = { group: "gate-${{ github.event_name == 'pull_request' && github.ref || github.sha }}", 'cancel-in-progress': 'true' };

/** Where the gate workflow breaks its lockdown, as plain sentences; empty when it keeps it. Each job is read on its own. */
function lockdownProblems(src) {
  const code = codeOf(src);
  const out = commonProblems(src);
  // #310: an if: skips the gate, and a skipped required check counts as passing; continue-on-error keeps a failed gate green.
  if (/(?:^\s*(?:- )?|[{,]\s*)['"]?if['"]?\s*:/m.test(code)) out.push('lets the gate job or a step be skipped');
  if (/(?:^\s*(?:- )?|[{,]\s*)['"]?continue-on-error['"]?\s*:/m.test(code)) out.push('lets the gate carry on after an error');
  if (!/^ {2}pull_request:\s*$/m.test(code) || !/^ {2}push:\n {4}branches: \[main\]$/m.test(code)) out.push('does not run on every pull request and every push to main');
  let w;
  try {
    w = readYaml(code);
  } catch (e) {
    return [...out, `is not in the YAML the check reads: ${e.message}`];
  }
  // #351, the security pair's first read, F1: an exact allow-list at every level, as the CodeQL workflow has, so no env, defaults, shell or checkout input changes what the lines below run.
  const extras = (where, obj, keys) => {
    if (isMap(obj)) for (const k of Object.keys(obj)) if (!keys.includes(k)) out.push(extraKey(where, k));
  };
  extras('the file', w, ['name', 'on', 'permissions', 'concurrency', 'jobs']);
  extras('on', w.on, ['pull_request', 'push']);
  // F2: the trigger values too, as the CodeQL check holds them, so no filter narrows when the gate runs.
  if (!same(w.on, { pull_request: null, push: { branches: ['main'] } })) out.push('does not run on every pull request and every push to main');
  if (!same(w.concurrency, CONCURRENCY)) out.push(CANCELS);
  const jobs = isMap(w.jobs) ? w.jobs : {};
  if (!same(Object.keys(jobs).sort(), ['audit', ...GATE_JOBS.map(([id]) => id)].sort())) out.push(JOB_IDS);
  if (isMap(jobs.audit)) {
    const job = jobs.audit;
    extras('audit', job, ['name', 'runs-on', 'timeout-minutes', 'steps']);
    if (job.name !== 'audit') out.push("audit's check is not named audit");
    if (job['runs-on'] !== 'ubuntu-24.04') out.push('audit does not run on ubuntu-24.04');
    if (!/^[1-9]\d*$/.test(job['timeout-minutes'] ?? '')) out.push('audit has no time limit');
    const raw = Array.isArray(job.steps) ? job.steps : [];
    if (raw.length !== 3) out.push('audit holds other steps than checkout, setup-node and the audit');
    [['uses', 'with'], ['uses', 'with'], ['name', 'run']].forEach((keys, i) => extras("audit's step " + (i + 1), raw[i], keys));
    extras("audit's step 1's with", raw[0]?.with, ['persist-credentials']);
    extras("audit's step 2's with", raw[1]?.with, ['node-version']);
    if (raw[1]?.with?.['node-version'] !== '24') out.push('audit runs another Node than 24');
    if (raw[2]?.run !== AUDIT) out.push("audit's step 3 does not run " + AUDIT);
  }
  for (const [id, runner, node, fullLine, dryStep, last, fullEnv] of GATE_JOBS) {
    if (!isMap(jobs[id])) continue;
    const job = jobs[id];
    const win = id === 'gate-windows';
    extras(id, job, ['name', 'runs-on', 'timeout-minutes', 'steps']);
    // The check's name is what the ruleset requires.
    if (job.name !== id) out.push(`${id}'s check is not named ${id}`);
    const raw = Array.isArray(job.steps) ? job.steps : [];
    if (raw.length !== 5 + last.length) out.push(`${id} holds other steps than checkout, setup-node, the packages, the dry run, the full tier and the ${last.length} after it`);
    const runKeys = ['name', 'run', ...(win ? ['shell'] : [])];
    [['uses', 'with'], ['uses', 'with'], runKeys, runKeys, fullEnv ? [...runKeys, 'env'] : runKeys, ...last.map(l => (typeof l === 'string' ? runKeys : [...runKeys, 'env']))].forEach((keys, i) => extras(`${id}'s step ${i + 1}`, raw[i], keys));
    extras(`${id}'s step 1's with`, raw[0]?.with, ['persist-credentials']);
    extras(`${id}'s step 2's with`, raw[1]?.with, ['node-version']);
    if (!isMap(raw[2]) || raw[2].run !== DEPS) out.push(`${id}'s step 3 does not run ${DEPS}`);
    if (isMap(raw[3]) && raw[3].run !== dryStep) out.push(`${id}'s dry-run step runs other lines than the dry run`);
    if (job['runs-on'] !== runner) out.push(`${id} does not run on ${runner}`);
    if (!/^[1-9]\d*$/.test(job['timeout-minutes'] ?? '')) out.push(`${id} has no time limit`);
    // A matrix renames the check, so the required check would never report.
    if (Object.hasOwn(job, 'strategy')) out.push(`${id} runs on a matrix`);
    const steps = Array.isArray(job.steps) ? job.steps.filter(isMap) : [];
    if (!steps.some(s => /^actions\/checkout@/.test(s.uses ?? ''))) out.push(`${id} does not check the repo out`);
    if (!steps.some(s => /^actions\/setup-node@/.test(s.uses ?? '') && s.with?.['node-version'] === node)) out.push(`${id} runs another Node than ${node}`);
    const dryRun = steps.filter(s => typeof s.run === 'string' && s.run.split('\n').some(l => l.trim() === DRY_RUN));
    const full = steps.filter(s => s.run === fullLine && same(s.env ?? null, fullEnv));
    if (!dryRun.length) out.push(`${id} does not run the install dry run`);
    if (!full.length) out.push(`${id} does not run the full tier`);
    last.forEach((l, i) => {
      const want = typeof l === 'string' ? { run: l, env: null } : l;
      const step = raw[5 + i];
      if (!(isMap(step) && step.run === want.run && same(step.env ?? null, want.env))) out.push(`${id}'s step ${6 + i} does not run ${want.run}${want.env ? ` with ${JSON.stringify(want.env)}` : ''}`);
    });
    // Git Bash runs the env -u lines above unchanged; pwsh, the runner's default, would not.
    if (win && [raw[2], ...dryRun, ...full, ...raw.slice(5)].some(s => !isMap(s) || s.shell !== 'bash')) out.push(`${id} does not run its steps in bash`);
  }
  // F4: every other job uses the very commits of checkout and setup-node that gate uses.
  const pinned = id => (Array.isArray(jobs[id]?.steps) ? jobs[id].steps : []).map(s => (isMap(s) ? s.uses : undefined));
  for (const [id] of GATE_JOBS.slice(1)) {
    [0, 1].forEach(i => {
      if (pinned(id)[i] !== pinned('gate')[i]) out.push(`${id}'s step ${i + 1} is not pinned to gate's commit`);
    });
  }
  return out;
}

const isMap = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const extraKey = (where, key) => `${where} holds ${key}, which the allow-list doesn't name`;
/** A line with a trailing comment cut, outside quotes. */
function uncommented(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) quote = c === quote ? null : quote;
    else if (c === "'" || c === '"') quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

/**
 * The small YAML a locked-down workflow is written in, as plain values: block
 * maps, block lists, a one-line flow list, quoted and plain scalars (all read
 * as text) and literal block scalars. It throws on anything else, a repeated
 * key included, so the allow-list never reads a shape it can't see.
 */
function readYaml(src): any {
  const raw = src.replace(/\r\n/g, '\n').split('\n');
  const rows = [];
  for (let n = 0; n < raw.length; n += 1) {
    const line = uncommented(raw[n]);
    if (line.trim() === '') continue;
    const indent = line.length - line.trimStart().length;
    if (line.slice(0, indent).includes('\t')) throw new Error(`a tab in the indent at line ${n + 1}`);
    const row: Record<string, any> = { indent, text: line.trim(), at: n + 1 };
    rows.push(row);
    if (/(?:^|:\s|-\s)\|-?$/.test(row.text)) {
      // A literal block scalar: every later line indented past its key, kept as text.
      const keyAt = indent + (/^(?:- )*/.exec(row.text)[0].length);
      const body = [];
      while (n + 1 < raw.length && (raw[n + 1].trim() === '' || raw[n + 1].length - raw[n + 1].trimStart().length > keyAt)) body.push(raw[(n += 1)]);
      while (body.length && body[body.length - 1].trim() === '') body.pop();
      const cut = Math.min(...body.filter(l => l.trim() !== '').map(l => l.length - l.trimStart().length));
      row.block = body.map(l => l.slice(cut)).join('\n') + '\n';
    }
  }
  const scalar = (s, at) => {
    if (/^'.*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'");
    if (/^".*"$/.test(s) && !s.includes('\\')) return s.slice(1, -1);
    if (/^['"[\]{}&*!|>%@`,]/.test(s) || /^<</.test(s)) throw new Error(`a value the check can't read at line ${at}`);
    return s;
  };
  const value = (s, at) => {
    if (s === '{}') return {};
    if (!s.startsWith('[')) return scalar(s, at);
    if (!s.endsWith(']')) throw new Error(`a flow list the check can't read at line ${at}`);
    const inner = s.slice(1, -1).trim();
    return inner === '' ? [] : inner.split(',').map(x => scalar(x.trim(), at));
  };
  let p = 0;
  const KEY = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/;
  const isItem = row => row.text === '-' || row.text.startsWith('- ');
  const block = indent => (isItem(rows[p]) ? list(indent) : map(indent));
  function map(indent) {
    const out = {};
    while (p < rows.length && rows[p].indent === indent && !isItem(rows[p])) {
      const row = rows[p];
      const m = KEY.exec(row.text);
      if (!m) throw new Error(`line ${row.at} is not a key and a value the check can read`);
      if (Object.hasOwn(out, m[1])) throw new Error(`the key ${m[1]} repeats at line ${row.at}`);
      p += 1;
      const rest = m[2] ?? '';
      if (row.block !== undefined) out[m[1]] = row.block;
      else if (rest !== '') out[m[1]] = value(rest, row.at);
      else if (p < rows.length && rows[p].indent > indent) out[m[1]] = block(rows[p].indent);
      else if (p < rows.length && rows[p].indent === indent && isItem(rows[p])) out[m[1]] = list(indent);
      else out[m[1]] = null;
    }
    return out;
  }
  function list(indent) {
    const out = [];
    while (p < rows.length && rows[p].indent === indent && isItem(rows[p])) {
      const row = rows[p];
      const rest = row.text === '-' ? '' : row.text.slice(2).trimStart();
      if (KEY.test(rest)) {
        // A map that starts on the dash's line: its first key sits two columns in.
        rows[p] = { ...row, indent: indent + 2, text: rest };
        out.push(map(indent + 2));
      } else {
        p += 1;
        if (row.block !== undefined) out.push(row.block);
        else if (rest !== '') out.push(value(rest, row.at));
        else out.push(p < rows.length && rows[p].indent > indent ? block(rows[p].indent) : null);
      }
    }
    return out;
  }
  if (!rows.length) return {};
  if (rows[0].indent !== 0) throw new Error(`line ${rows[0].at} is indented at the top`);
  const doc = map(0);
  if (p < rows.length) throw new Error(`line ${rows[p].at} sits where the check can't place it`);
  return doc;
}

/** Whether YAML text uses an anchor, an alias, a merge key or a flow mapping, outside quotes. */
const yamlFormUsed = text =>
  text
    .split('\n')
    .map(l => uncommented(l).replace(/'[^']*'|"[^"]*"/g, "''"))
    .some(l => /(?:^|:\s+|-\s+|[[,]\s*)[&*][^\s,\]]/.test(l.trim()) || /(?:^|\s|-\s)<<\s*:/.test(l) || /(?:^|:\s|-\s|[[,]\s*)\{/.test(l.trim()));

// Skips a run Dependabot started, and a run on Dependabot's pull request that another account's push started.
const DEPENDABOT_SKIP = "github.actor != 'dependabot[bot]' && github.event.pull_request.user.login != 'dependabot[bot]'";
const SHA = '[0-9a-f]{40}';
const STEPS = [
  ['actions/checkout', ['persist-credentials']],
  ['github/codeql-action/init', ['languages', 'build-mode', 'config']],
  ['github/codeql-action/analyze', ['category']],
];

/**
 * Where the CodeQL workflow breaks its allow-list, as plain sentences; empty
 * when it keeps it. Every level holds exactly the keys #239's S4 names, plus
 * the top-level name and the strategy's fail-fast (ADR 0058), and each value
 * is the one they set. `gateSrc` is gate.yml's text, whose checkout pin this
 * file's must match.
 */
function codeqlProblems(src, gateSrc) {
  const code = codeOf(src);
  const out = [];
  const extras = (where, obj, keys) => {
    if (!isMap(obj)) return out.push(`${where} is not a map`);
    for (const k of Object.keys(obj)) if (!keys.includes(k)) out.push(`${where} holds ${k}, which the allow-list doesn't name`);
    for (const k of keys) if (!Object.hasOwn(obj, k)) out.push(`${where} lacks ${k}`);
  };
  if (/^\s*(?:-\s+)?run:/m.test(code)) out.push('runs a shell command');
  if (/^\s*(?:-\s+)?env:/m.test(code)) out.push('sets environment variables');
  if (/\bsecrets\b|\$\{\{\s*github\.token|GITHUB_TOKEN/i.test(code)) out.push('reads a secret or the token');
  if (HIDDEN.test(src)) out.push(HIDES);
  if (/upload-artifact|\bcache\b/.test(code)) out.push('uploads or caches the workspace');
  if (yamlFormUsed(code)) out.push('uses a YAML anchor, alias, merge key or flow mapping');
  let w;
  try {
    w = readYaml(code);
  } catch (e) {
    return [...out, `is not in the YAML the check reads: ${e.message}`];
  }

  extras('the file', w, ['name', 'on', 'permissions', 'jobs']);
  if (w.name !== 'codeql') out.push('is not named codeql');
  const on = isMap(w.on) ? w.on : {};
  extras('on', on, ['push', 'pull_request', 'schedule', 'workflow_dispatch']);
  const weekly = Array.isArray(on.schedule) && on.schedule.length === 1 && isMap(on.schedule[0]) && same(Object.keys(on.schedule[0]), ['cron']) && /^\d{1,2} \d{1,2} \* \* [0-6]$/.test(on.schedule[0].cron);
  if (!same(Object.keys(on).sort(), ['pull_request', 'push', 'schedule', 'workflow_dispatch']) || !same(on.push, { branches: ['main'] }) || on.pull_request !== null || !weekly) {
    out.push('runs on other triggers than a push to main, every pull request, a weekly schedule and a manual run');
  }
  if (Object.hasOwn(on, 'workflow_dispatch') && on.workflow_dispatch !== null) out.push('takes inputs on a manual run');
  if (!same(w.permissions, { contents: 'read' })) out.push('asks for more than read access to the contents at the top level');

  if (!isMap(w.jobs) || !same(Object.keys(w.jobs), ['analyze'])) out.push('holds another job than analyze');
  const job = isMap(w.jobs?.analyze) ? w.jobs.analyze : {};
  extras('the job', job, ['if', 'runs-on', 'timeout-minutes', 'permissions', 'strategy', 'steps']);
  if (!same(job.permissions, { contents: 'read', 'security-events': 'write' })) out.push('gives the job other permissions than contents: read and security-events: write');
  if (job.if !== DEPENDABOT_SKIP) out.push("does not skip Dependabot's pull requests");
  if (job['runs-on'] !== 'ubuntu-24.04' || !/^[1-9]\d*$/.test(job['timeout-minutes'] ?? '')) out.push('does not run on ubuntu-24.04 with a time limit');
  extras('the strategy', job.strategy, ['fail-fast', 'matrix']);
  if (isMap(job.strategy) && job.strategy['fail-fast'] !== 'false') out.push('lets one language cancel the other');
  extras('the matrix', job.strategy?.matrix, ['language']);
  if (!same(job.strategy?.matrix?.language, ['actions', 'javascript-typescript'])) out.push('analyses other languages than actions and javascript-typescript');

  const steps = Array.isArray(job.steps) ? job.steps : [];
  const pins = [];
  if (steps.length !== STEPS.length || !steps.every((s, i) => isMap(s) && new RegExp(`^${STEPS[i][0]}@${SHA}$`).test(s.uses ?? ''))) out.push('holds other steps than checkout, CodeQL init and CodeQL analyze');
  STEPS.forEach(([action, inputs], i) => {
    const step = steps[i];
    if (!isMap(step)) return;
    const pin = new RegExp(`^${action}@(${SHA})$`).exec(step.uses ?? '');
    if (!pin) out.push(`step ${i + 1} is not ${action} pinned to a full commit SHA`);
    pins.push(pin?.[1]);
    extras(`step ${i + 1}`, step, ['uses', 'with']);
    extras(`step ${i + 1}'s with`, step.with, inputs);
  });
  const gatePin = new RegExp(`uses: actions/checkout@(${SHA})`).exec(codeOf(gateSrc))?.[1];
  if (pins[0] && pins[0] !== gatePin) out.push('pins checkout to another commit than gate.yml');
  if (pins[1] && pins[2] && pins[1] !== pins[2]) out.push('pins init and analyze to different commits');

  const [checkout, init, analyze] = steps.map(s => (isMap(s?.with) ? s.with : {}));
  if (checkout && checkout['persist-credentials'] !== 'false') out.push('leaves the token in the checkout');
  if (init && (init.languages !== '${{ matrix.language }}' || init['build-mode'] !== 'none')) out.push('does not run init on the matrix language with build-mode none');
  if (init && typeof init.config === 'string') {
    if (yamlFormUsed(init.config)) out.push('uses a YAML anchor, alias, merge key or flow mapping');
    let config;
    try {
      config = readYaml(init.config);
    } catch (e) {
      out.push(`holds a config the check can't read: ${e.message}`);
    }
    if (config) {
      extras('config', config, ['paths-ignore']);
      if (!same(config['paths-ignore'], ['gates/tests/*.test.mjs', 'gates/tests/*.test.mts'])) out.push('leaves other paths out of the scan than the gate\'s test files');
    }
  } else if (init) out.push('holds no config for init');
  if (analyze && analyze.category !== '/language:${{ matrix.language }}') out.push("uploads under another category than default setup's");
  return [...new Set(out)];
}

// The review workflow ran on every push to every pull request; it is gone, and a file by its name is refused.
const REVIEW_GONE = 'is the review workflow PACT-113 removed';
const isReviewFile = n => /^claude-code-review\.ya?ml$/i.test(n);
/** A value with every map's keys in order, so two maps compare by what they hold. */
const sorted = v => (isMap(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
const sameSet = (a, b) => same(sorted(a), sorted(b));

// A file allowed a load the check can't read, with why it can't load a test file.
const UNREAD_LOADS = new Map([
  ['gates/install-run.mts', "loads a gate module's core from the staged copy, by names the runner holds; the install stages no test file"],
  // PACT-290, PACT-297: the one package loader. createRequire rooted at a deps manifest beside it, loading a bare package
  // name its callers give as a literal; it refuses a relative or absolute specifier, so it loads no file by path.
  ['pact/deps-load.mts', "loads the pact's npm packages by bare name, through createRequire rooted at the deps folder beside it"],
  ['docs/toc.mjs', "loads its npm packages by literal bare name, through createRequire rooted at pact/deps in the folder above the script's folder"],
]);

/**
 * Where a file outside gates/tests/ loads a file inside it, by a static import
 * or export, a dynamic import() or a require(), with each relative specifier
 * resolved from the file's own folder; or loads by a specifier that is not a
 * string literal (a template with a substitution included), or through
 * createRequire, unless UNREAD_LOADS names the file. It reads the code's
 * tokens, so a comment, a string or a pattern that holds the words is not a
 * load. `files` maps each repo-relative path to its text.
 */
function premiseProblems(files) {
  const out = [];
  for (const [rel, src] of files) {
    if (rel.startsWith('gates/tests/')) continue;
    const toks = tokens(src);
    const unread = () => {
      if (!UNREAD_LOADS.has(rel)) out.push(`${rel} loads a module by a specifier that is not a string literal`);
    };
    toks.forEach((tk, i) => {
      if (tk.t !== 'word' || toks[i - 1]?.v === '.') return;
      const [next, arg, close] = [toks[i + 1], toks[i + 2], toks[i + 3]];
      let spec = null;
      if ((tk.v === 'from' || tk.v === 'import') && next?.t === 'str') spec = next.v;
      else if ((tk.v === 'import' || tk.v === 'require') && next?.v === '(') {
        if (arg?.t === 'str' && close?.v === ')') spec = arg.v;
        else unread();
      } else if (tk.v === 'createRequire') unread();
      if (spec === null || !(spec.startsWith('./') || spec.startsWith('../'))) return;
      const to = posix.normalize(posix.join(posix.dirname(rel), spec));
      if (to === 'gates/tests' || to.startsWith('gates/tests/')) out.push(`${rel} loads ${spec}, a file under gates/tests/`);
    });
  }
  return [...new Set(out)];
}

// #356: a control character but a tab or a line feed (C0, DEL and C1, the QA pair's read), a lone carriage return and next line among them, or a Unicode line break.
const BREAKS = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]/;
// PACT-314 C4: the clef-pins workflow keeps the common lockdown and runs only on its schedule and by hand, so it never blocks a pull request.
const CLEF_PINS_TRIGGERS = 'runs on triggers other than its schedule and workflow_dispatch';
/** Where the clef-pins workflow breaks its rules, as plain sentences; empty when it keeps them. */
function clefPinsProblems(src) {
  const out = commonProblems(src);
  let w;
  try {
    w = readYaml(codeOf(src));
  } catch (e) {
    return [...out, `is not in the YAML the check reads: ${e.message}`];
  }
  if (!isMap(w.on) || !same(Object.keys(w.on).sort(), ['schedule', 'workflow_dispatch'])) out.push(CLEF_PINS_TRIGGERS);
  return out;
}

// PACT-363: the alert opens one issue at a time, names no package or advisory (the repo is public), and counts only its own bot's issues.
// The weekly audit's one write permission, issues: write, sits on a job that runs no repo code, so the whole file is held to this one value.
const WEEKLY_AUDIT = 'is not exactly the weekly audit and the job that tells the owner';
const TELL_OWNER = String.raw`title='The weekly dependency audit failed'
open=$(gh api "repos/$GITHUB_REPOSITORY/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100" --jq ".[] | select(.title == \"$title\") | .html_url") || open=''
if [ -n "$open" ]; then echo "already open: $open"; exit 0; fi
gh issue create --repo "$GITHUB_REPOSITORY" --assignee "$GITHUB_REPOSITORY_OWNER" --title "$title" --body "The run: $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
`;
/** Where the weekly audit breaks its rules, as plain sentences; empty when it keeps them. Its audit runs the very steps of the gate workflow's audit job. */
function weeklyAuditProblems(src, gateSrc) {
  const out = HIDDEN.test(src) ? [HIDES] : [];
  let w;
  let gate;
  try {
    w = readYaml(codeOf(src));
    gate = readYaml(codeOf(gateSrc));
  } catch (e) {
    return [...out, `is not in the YAML the check reads: ${e.message}`];
  }
  const want = {
    name: 'audit-weekly',
    on: { schedule: [{ cron: '11 6 * * 1' }], workflow_dispatch: null },
    permissions: { contents: 'read' },
    jobs: {
      'audit-weekly': { name: 'audit-weekly', 'runs-on': 'ubuntu-24.04', 'timeout-minutes': '2', steps: gate.jobs?.audit?.steps },
      'tell-owner': {
        name: 'tell-owner',
        needs: 'audit-weekly',
        if: "always() && needs.audit-weekly.result != 'success'",
        'runs-on': 'ubuntu-24.04',
        'timeout-minutes': '2',
        permissions: { issues: 'write' },
        steps: [{ name: 'Open an issue assigned to the owner', env: { GH_TOKEN: '${{ github.token }}' }, run: TELL_OWNER }],
      },
    },
  };
  if (!sameSet(w, want)) out.push(WEEKLY_AUDIT);
  return out;
}

// PACT-412 C1: the release-please workflow holds write permissions only for its one step, which keeps the release PR and makes the release and its tag with github.token.
const RELEASE_PLEASE_ACTION = new RegExp(`^googleapis/release-please-action@${SHA}$`);
const RELEASE_PLEASE_ALLOW = 'is not exactly the release-please workflow';
function releasePleaseProblems(src) {
  const code = codeOf(src);
  const out = HIDDEN.test(src) ? [HIDES] : [];
  if (/pull_request_target|workflow_run/.test(code)) out.push('runs on a trigger that holds secrets or a write token');
  if (/\bsecrets\b/i.test(code)) out.push('reads a secret');
  if (/(?:^\s*(?:- )?|[{,]\s*)['"]?environment['"]?\s*:/im.test(code)) out.push('names a deployment environment');
  if (/actions\/checkout/.test(code)) out.push('checks out the repo');
  let w;
  try {
    w = readYaml(code);
  } catch (e) {
    return [...out, `is not in the YAML the check reads: ${e.message}`];
  }
  // Any full commit of the one action, so Dependabot can move it.
  const uses = w.jobs?.['release-please']?.steps?.[0]?.uses;
  const want = {
    name: 'release-please',
    on: { push: { branches: ['main'] }, workflow_dispatch: null },
    permissions: {},
    concurrency: { group: 'release-please', 'cancel-in-progress': 'false' },
    jobs: {
      'release-please': {
        if: "github.ref == 'refs/heads/main'",
        'runs-on': 'ubuntu-24.04',
        'timeout-minutes': '10',
        permissions: { contents: 'write', 'pull-requests': 'write', issues: 'write' },
        steps: [{ uses, with: { token: '${{ github.token }}' } }],
      },
    },
  };
  if (!RELEASE_PLEASE_ACTION.test(uses ?? '') || !sameSet(w, want)) out.push(RELEASE_PLEASE_ALLOW);
  return out;
}

// PACT-238 C3: the pr-title workflow runs read-only against base.sha and checks PR titles, version moves and the lens block (PACT-73 C5: again when a draft is marked ready).
const PR_TITLE_ALLOW = 'is not exactly the pr-title workflow';
const PR_TITLE_RUN = 'env -u NODE_OPTIONS node .github/scripts/check-pr-title.mjs';
function prTitleProblems(src, gateSrc) {
  const code = codeOf(src);
  const out = HIDDEN.test(src) ? [HIDES] : [];
  if (/pull_request_target|workflow_run/.test(code)) out.push('runs on a trigger that holds secrets or a write token');
  if (/\bsecrets\b/i.test(code)) out.push('reads a secret');
  if (/(?:^\s*(?:- )?|[{,]\s*)['"]?environment['"]?\s*:/im.test(code)) out.push('names a deployment environment');
  let w;
  let gate;
  try {
    w = readYaml(code);
    gate = readYaml(codeOf(gateSrc));
  } catch (e) {
    return [...out, `is not in the YAML the check reads: ${e.message}`];
  }
  const gateSteps = Array.isArray(gate.jobs?.gate?.steps) ? gate.jobs.gate.steps : [];
  const checkoutUse = gateSteps[0]?.uses;
  const setupNodeUse = gateSteps[1]?.uses;
  const job = w.jobs?.['pr-title'];
  const timeout = isMap(job) ? job['timeout-minutes'] : '';
  const want = {
    name: 'pr-title',
    on: { pull_request: { types: ['opened', 'edited', 'synchronize', 'reopened', 'ready_for_review'] } },
    permissions: {},
    concurrency: { group: 'pr-title-${{ github.event.pull_request.number || github.sha }}', 'cancel-in-progress': 'true' },
    jobs: {
      'pr-title': {
        name: 'pr-title',
        'runs-on': 'ubuntu-24.04',
        'timeout-minutes': timeout,
        permissions: { contents: 'read', 'pull-requests': 'read', issues: 'read' },
        steps: [
          { uses: checkoutUse, with: { ref: '${{ github.event.pull_request.base.sha }}', 'persist-credentials': 'false' } },
          { uses: setupNodeUse, with: { 'node-version': '24' } },
          {
            name: 'Check pull request title, version moves and lens block',
            env: {
              GITHUB_TOKEN: '${{ github.token }}',
              OWNER_ID: '${{ github.repository_owner_id }}',
              ACTOR_ID: '${{ github.actor_id }}',
              PR_NUMBER: '${{ github.event.pull_request.number }}',
              DISPATCH_SHA: '${{ github.event.pull_request.head.sha }}',
            },
            run: PR_TITLE_RUN,
          },
        ],
      },
    },
  };
  if (!/^[1-9]\d*$/.test(timeout ?? '') || !sameSet(w, want)) out.push(PR_TITLE_ALLOW);
  return out;
}

/** Where the workflow folder breaks the lockdown: the gate workflow's own, the CodeQL workflow's allow-list, the clef-pins workflow's schedule-only rule, the weekly audit's exact value, the release-please and pr-title allow-lists, every other file's common lockdown, no review workflow, and no other job named after a gate job or pr-title. */
function folderProblems(files) {
  const out = [];
  if (!files.has('gate.yml')) out.push('has no gate.yml');
  for (const [name, src] of files) {
    const problems = name === 'gate.yml'
      ? lockdownProblems(src)
      : name === 'codeql.yml'
        ? codeqlProblems(src, files.get('gate.yml') ?? '')
        : name === 'clef-pins.yml'
          ? clefPinsProblems(src)
          : name === 'audit-weekly.yml'
            ? weeklyAuditProblems(src, files.get('gate.yml') ?? '')
            : name === 'release-please.yml'
              ? releasePleaseProblems(src)
              : name === 'pr-title.yml'
                ? prTitleProblems(src, files.get('gate.yml') ?? '')
                  : commonProblems(src);
    out.push(...problems.map(p => `${name} ${p}`));
    if (isReviewFile(name)) out.push(`${name} ${REVIEW_GONE}`);
    // #356: the reader splits lines on a line feed alone, so any other break, or a control character but a tab, could hide a key from it.
    if (BREAKS.test(src.replace(/\r\n/g, '\n'))) out.push(`${name} holds a line break or control character other than a line feed`);
    if (name === 'gate.yml') continue;
    // #357: the jobs as the reader sees them, so a spelling a line match misses still counts; a file it can't read is refused.
    let w;
    try {
      w = readYaml(codeOf(src));
    } catch {
      out.push(`${name} can't be read by the check`);
    }
    const reserved = name === 'pr-title.yml' ? GATE_JOBS.map(([g]) => g) : [...GATE_JOBS.map(([g]) => g), 'pr-title'];
    for (const [id, job] of Object.entries<any>(isMap(w?.jobs) ? w.jobs : {})) {
      // The security pair's F1 and H1: a block scalar keeps its line break, and GitHub may match a check's name in any case.
      const named = isMap(job) && typeof job.name === 'string' ? job.name.trim().toLowerCase() : null;
      const hit = reserved.find(g => g === id.toLowerCase() || g === named);
      if (hit) out.push(`${name} defines a job or check named ${hit}`);
      if (named?.includes('${{')) out.push(`${name} names a job with an expression`);
    }
    // #351: gate-windows is the second required check's name. Trailing comments are cut and a key may be quoted (the first read's F4).
    const code = codeOf(src).split('\n').map(uncommented).join('\n');
    for (const id of reserved) {
      if (new RegExp(`^ {2}['"]?${id}['"]?:\\s*$|^\\s+(?:- )?['"]?name['"]?:\\s*['"]?${id}['"]?\\s*$`, 'm').test(code)) out.push(`${name} defines a job or check named ${id}`);
    }
  }
  return out;
}
// The security pair's H2: an extension in another case is read too.
const isWorkflow = n => /\.ya?ml$/i.test(n);
/** The workflow folder as file names and texts; a test may hand in its own listing and reader. */
const realFolder = (names = readdirSync(WORKFLOWS), read = n => readFileSync(join(WORKFLOWS, n), 'utf8')) => new Map(names.filter(isWorkflow).map(n => [n, read(n)]));

test('the gate workflow keeps its lockdown', () => {
  assert.deepEqual(lockdownProblems(readFileSync(WORKFLOW, 'utf8')), []);
});

// PACT-153 C6: the required job's type check can't be dropped, let install scripts run, or move ahead of the suite.
const FETCH_STEP = "      - name: Fetch the checks' packages\n        run: " + CHECKS_FETCH + '\n';
const CHECK_STEP = '      - name: Type check\n        run: ' + TYPECHECK + '\n';
const SUITE_STEP = "      - name: Gate suite, full tier\n        env:\n          PACT_KEYRING_TESTS: '1'\n        run: |\n" + LINUX_FULL.split('\n').filter(Boolean).map(l => `          ${l}\n`).join('');
for (const [label, plant, says] of [
  ['drops the type check', s => s.replace(CHECK_STEP, ''), "gate's step 9 does not run " + TYPECHECK],
  ["lets the checks' packages run install scripts", s => s.replace(CHECKS_FETCH, CHECKS_FETCH.replace(' --ignore-scripts', '')), "gate's step 8 does not run " + CHECKS_FETCH],
  ["lets the pact's packages run install scripts", s => s.replace(DEPS, DEPS.replace(' --ignore-scripts', '')), "gate's step 3 does not run " + DEPS],
  ["fetches the pact's packages after the dry run", s => s.replace(/(\n {2}gate:\n[\s\S]*?)( {6}- name: Fetch the pact's packages\n {8}run: [^\n]*\n)( {6}- name: Install dry run[^\n]*\n(?: {8}[^\n]*\n)+)/, '$1$3$2'), "gate's step 3 does not run " + DEPS],
  ['drops the audit job', s => s.replace(/\n {2}audit:\n[\s\S]*?(?=\n {2}gate:\n)/, ''), JOB_IDS],
  ['lets the audit job pass whatever it finds', s => s.replace(AUDIT, AUDIT + ' || true'), "audit's step 3 does not run " + AUDIT],
  ["fetches the checks' packages before the suite", s => s.replace(FETCH_STEP, '').replace(SUITE_STEP, FETCH_STEP + SUITE_STEP), "gate's step 6 does not run " + TOC],
  ['drops the package signature check from gate-windows', s => s.replace(/( {6}- name: Package signatures and provenance\n {8}shell: bash\n {8}run: [^\n]*\n)/, ''), 'gate-windows holds other steps than checkout, setup-node, the packages, the dry run, the full tier and the 1 after it'],
  ["runs the suite without the key store's real-backend tests", s => s.replace(/(\n {2}gate-windows:\n[\s\S]*?)\n {8}env:\n {10}PACT_KEYRING_TESTS: '1'/, '$1'), 'gate-windows does not run the full tier'],
  // ADR 0095: the Windows job's temp folder is on the checkout's drive.
  ["leaves the Windows suite's temp folder on the default drive", s => s.replace(/(name: Gate suite, full tier\n {8}shell: bash\n[\s\S]*?)\n {10}export TEMP=[^\n]*/, '$1'), 'gate-windows does not run the full tier'],
  ['lets the Markdown lint fix files', s => s.replace(MDLINT, MDLINT + ' --fix'), "gate's step 10 does not run " + MDLINT],
  // PACT-488 C3, C5: the step fails when the site has no test file.
  ["lets the site's unit tests pass when there are none", s => s.replace(/ {10}if \[ -z [^\n]*\n/, ''), "gate's step 7 does not run " + SITE_TESTS],
] satisfies [string, (...args: any[]) => any, string][]) {
  test('bad case: the gate allow-list catches a workflow that ' + label, () => {
    const src = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
    const planted = plant(src);
    assert.notEqual(planted, src, 'the plant changed the file');
    assert.ok(lockdownProblems(planted).includes(says), lockdownProblems(planted).join('\n'));
  });
}

// PACT-102: the Node 26 job can't fall back to the floor, leave gate's pinned commits or go, and the floor jobs can't move to 26. Each plant is anchored to its own job.
const NODE26_SETUP = "          node-version: '26'\n";
const NODE26_JOB = /\n {2}gate-node26:\n[\s\S]*$/;
for (const [label, plant, says] of [
  ['runs the Node 26 job on Node 24', s => s.replace(NODE26_SETUP, "          node-version: '24'\n"), 'gate-node26 runs another Node than 26'],
  ['moves gate to Node 26', s => s.replace(/(\n {2}gate:\n[\s\S]*?node-version: )'24'/, "$1'26'"), 'gate runs another Node than 24'],
  ['pins the Node 26 job to another setup-node commit', s => s.replace(/(\n {2}gate-node26:\n[\s\S]*?setup-node@)[0-9a-f]{40}/, `$1${'0'.repeat(40)}`), "gate-node26's step 2 is not pinned to gate's commit"],
  ['drops the Node 26 job', s => s.replace(NODE26_JOB, '\n'), JOB_IDS],
] satisfies [string, (...args: any[]) => any, string][]) {
  test('bad case: the gate allow-list catches a workflow that ' + label, () => {
    const src = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
    const planted = plant(src);
    assert.notEqual(planted, src, 'the plant changed the file');
    assert.ok(lockdownProblems(planted).includes(says), lockdownProblems(planted).join('\n'));
  });
}

test('every workflow file keeps the lockdown, and only the gate workflow names a gate job', () => {
  assert.deepEqual(folderProblems(realFolder()), []);
});

const OTHER = "name: other\non:\n  pull_request:\npermissions:\n  contents: read\njobs:\n  lint:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo ok\n";
test('a CRLF line ending and a tab are not read as a stray line break', () => {
  const files = new Map([...realFolder(), ['other.yml', OTHER.replace('echo ok', 'echo\tok').replace(/\n/g, '\r\n')]]);
  assert.ok(!folderProblems(files).includes('other.yml holds a line break or control character other than a line feed'), folderProblems(files).join('\n'));
});


// PACT-314 C4, the family's one bad case: the clef-pins workflow with a push trigger is refused.
test('bad case: the folder check refuses a clef-pins workflow that runs on push', () => {
  const files = realFolder();
  assert.deepEqual(folderProblems(files), [], 'control: the real folder passes');
  const broken = files.get('clef-pins.yml').replace('  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n');
  assert.deepEqual(folderProblems(new Map([...files, ['clef-pins.yml', broken]])), [`clef-pins.yml ${CLEF_PINS_TRIGGERS}`]);
});

// PACT-363, the family's one bad case: the weekly audit is there, and one whose alert can't fire is refused.
test('bad case: the folder check refuses a weekly audit that never tells the owner', () => {
  const files = realFolder();
  assert.deepEqual(folderProblems(files), [], 'control: the real folder passes');
  const src = files.get('audit-weekly.yml') ?? '';
  const broken = src.replace("always() && needs.audit-weekly.result != 'success'", 'false');
  assert.notEqual(broken, src, 'the plant changed the file');
  assert.deepEqual(folderProblems(new Map([...files, ['audit-weekly.yml', broken]])), [`audit-weekly.yml ${WEEKLY_AUDIT}`]);
});

// PACT-363 C3: what the alert's script does, run as GitHub runs it (bash -e) with a stand-in for gh.
const FAKE_GH = `gh() {
  if [ "$1" = api ]; then
    case "$FAKE" in open) echo https://github.com/o/r/issues/1 ;; broken) return 1 ;; esac
  else
    printf '%s\\n' "$@"
  fi
}
`;
const CREATED = 'issue\ncreate\n--repo\no/r\n--assignee\no\n--title\nThe weekly dependency audit failed\n--body\nThe run: https://github.com/o/r/actions/runs/7\n';
for (const [label, fake, prints] of [
  ['opens one issue assigned to the owner when none is open', 'none', CREATED],
  ['opens no second issue while one is open', 'open', 'already open: https://github.com/o/r/issues/1\n'],
  ['opens the issue anyway when the look-up fails', 'broken', CREATED],
]) {
  test('the weekly audit alert ' + label, () => {
    const script = readYaml(codeOf(realFolder().get('audit-weekly.yml'))).jobs['tell-owner'].steps[0].run;
    const env = { ...process.env, FAKE: fake, GITHUB_REPOSITORY: 'o/r', GITHUB_REPOSITORY_OWNER: 'o', GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: '7' };
    const r = spawnSync(BASH, ['-e', '-c', FAKE_GH + script], { encoding: 'utf8', env });
    assert.equal(r.status, 0, `${r.error ?? ''}${r.stderr}`);
    assert.equal(r.stdout, prints);
  });
}

// PACT-102 C4: another workflow file can't take the Node 26 job's name.
test('bad case: the folder check catches a second workflow file with a job named gate-node26', () => {
  const files = new Map([...realFolder(), ['other.yml', OTHER.replace('  lint:', '  gate-node26:')]]);
  assert.ok(folderProblems(files).includes('other.yml defines a job or check named gate-node26'), folderProblems(files).join('\n'));
});

// #244 C2: the CodeQL workflow as it is passes its allow-list.
test('the CodeQL workflow keeps its allow-list', () => {
  assert.deepEqual(codeqlProblems(readFileSync(CODEQL, 'utf8'), readFileSync(WORKFLOW, 'utf8')), []);
});

// PACT-105: the CodeQL allow-list's #-line rule catches a secret read hidden in its config.
test('bad case: the CodeQL allow-list catches a secret read in its config on a line that starts with #', () => {
  const src = readFileSync(CODEQL, 'utf8').replace(/\r\n/g, '\n');
  const planted = src.replace('            paths-ignore:', '            # ${{ secrets.X }}\n            paths-ignore:');
  assert.notEqual(planted, src, 'the plant changed the file');
  assert.ok(codeqlProblems(planted, readFileSync(WORKFLOW, 'utf8')).includes(HIDES), codeqlProblems(planted, readFileSync(WORKFLOW, 'utf8')).join('\n'));
});

// PACT-113: the review workflow is gone, and a file by its name, in any case or extension, is refused.
for (const name of ['claude-code-review.yml', 'Claude-Code-Review.yml', 'claude-code-review.yaml']) {
  test('bad case: the folder check refuses a review workflow named ' + name, () => {
    const files = realFolder();
    assert.deepEqual(folderProblems(files), [], 'control: the real folder passes');
    // OTHER passes the common lockdown, so the name alone is what the check refuses.
    files.set(name, OTHER);
    assert.deepEqual(folderProblems(files), [name + ' ' + REVIEW_GONE]);
  });
}

const realSources = () => {
  const listed = execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8' }).split('\0');
  return new Map(listed.filter(rel => /\.[cm]?[jt]s$/.test(rel) && !rel.startsWith('gates/tests/')).map(rel => [rel, readFileSync(join(REPO, rel), 'utf8')]));
};

// #244 C3: nothing outside the test folder loads a file inside it, so leaving the test files out of the scan leaves no shipped code unscanned.
test('nothing outside gates/tests/ loads a file inside it', () => {
  const sources = realSources();
  // A listing that came back empty or cut short would pass everything below.
  assert.ok(sources.size > 20 && sources.has('gates/install.mjs') && sources.has('pact/tools/poster.mts') && [...sources.keys()].some(p => p.endsWith('.mts')), `the listing holds ${sources.size} files`);
  assert.deepEqual(premiseProblems(sources), []);
});

// #244 C3: the premise test reads code, so the words in a comment, a string or a pattern are not a load.
test('the premise test reads no load into a comment, a string or a pattern', () => {
  const text = "// import(name) and require(name)\nconst s = 'import(name)';\nconst t = `createRequire(${x})`;\nconst re = /\\bimport\\s*\\(/;\n";
  assert.deepEqual(premiseProblems(new Map([['gates/planted.mjs', text]])), []);
});

// PACT-238 C1: no workflow file may use workflow_run, including the removed beta release workflow's name.
for (const name of ['release.yml', 'other.yml']) {
  test(`bad case: the folder check refuses ${name} using workflow_run`, () => {
    const files = realFolder();
    assert.deepEqual(folderProblems(files), [], 'control: the real folder passes');
    const broken = OTHER.replace('  pull_request:', '  workflow_run:\n    workflows: [gate]\n    types: [completed]');
    assert.ok(folderProblems(new Map([...files, [name, broken]])).includes(`${name} runs on a trigger that holds secrets or a write token`));
  });
}

// PACT-105 C23: the tightened common rules, one bad case each: no environment, a secret in any case, no expression on a #-line.
for (const [label, other, says] of [
  ['names an environment', OTHER.replace('    steps:', '    environment: release\n    steps:'), 'other.yml names a deployment environment'],
  ['reads a secret in capitals', OTHER.replace('echo ok', 'echo ${{ SECRETS.X }}'), 'other.yml reads a secret or the token'],
  ['hides an expression on a script line that starts with #', OTHER.replace('run: echo ok', 'run: |\n          # ${{ github.event.pull_request.title }}\n          echo ok'), `other.yml ${HIDES}`],
]) {
  test(`bad case: the folder check catches a second workflow file that ${label}`, () => {
    const files = new Map([...realFolder(), ['other.yml', other]]);
    assert.ok(folderProblems(files).includes(says), folderProblems(files).join('\n'));
  });
}

// PACT-238 C2/C3: readYaml accepts empty {} and still rejects non-empty flow mappings; pr-title is reserved; release-please and pr-title allow-lists catch planted regressions.
test('readYaml accepts empty {} and refuses a non-empty flow mapping', () => {
  assert.deepEqual(readYaml('permissions: {}\n'), { permissions: {} });
  assert.throws(() => readYaml('permissions: {contents: read}\n'), /can't read/);
});

test('bad case: the folder check refuses another workflow defining a job named pr-title', () => {
  const files = new Map([...realFolder(), ['other.yml', OTHER.replace('  lint:', '  pr-title:')]]);
  assert.ok(folderProblems(files).includes('other.yml defines a job or check named pr-title'), folderProblems(files).join('\n'));
});

// PACT-412 C1: no step can be added.
test('bad case: release-please.yml with one more step is refused', () => {
  const files = realFolder();
  const src = files.get('release-please.yml');
  // Last, so the pin's own check on the first step still passes.
  const broken = `${src}      - run: curl -s https://example.invalid\n`;
  assert.ok(folderProblems(new Map([...files, ['release-please.yml', broken]])).includes(`release-please.yml ${RELEASE_PLEASE_ALLOW}`));
});

// PACT-412 C1: an update of the action keeps the gate green, and nothing looser than a full commit of that action does.
test('release-please.yml may pin its action to any full commit, and to nothing else', () => {
  const files = realFolder();
  const src = files.get('release-please.yml');
  const withPin = pin => {
    const changed = src.replace(/uses: \S+/, `uses: ${pin}`);
    assert.notEqual(changed, src, 'the plant changed the file');
    return folderProblems(new Map([...files, ['release-please.yml', changed]]));
  };
  assert.deepEqual(withPin(`googleapis/release-please-action@${'a'.repeat(40)}`), []);
  for (const pin of ['googleapis/release-please-action@v5.0.1', `someone/googleapis/release-please-action@${'a'.repeat(40)}`]) assert.ok(withPin(pin).includes(`release-please.yml ${RELEASE_PLEASE_ALLOW}`), pin);
});

test('bad case: pr-title.yml checking out head.sha is refused', () => {
  const files = realFolder();
  const src = files.get('pr-title.yml');
  const broken = src.replace('github.event.pull_request.base.sha', 'github.event.pull_request.head.sha');
  assert.notEqual(broken, src, 'the plant changed the file');
  assert.ok(folderProblems(new Map([...files, ['pr-title.yml', broken]])).includes(`pr-title.yml ${PR_TITLE_ALLOW}`));
});

/** Each update entry in dependabot.yml that is not weekly, or does not hold every release back exactly 7 days, athanor's in the pact's packages excepted (ADR 0166). readYaml reads the 7 as text. */
const uncooled = (src: string): string[] => readYaml(src).updates
  .filter((u: any) => u.schedule?.interval !== 'weekly' || JSON.stringify(u.cooldown) !== JSON.stringify({ 'default-days': '7', ...(u.directory === '/pact/deps' ? { exclude: ['@mephistopheles4/athanor'] } : {}) })).map((u: any) => u['package-ecosystem']);
const dependabot = () => readFileSync(join(REPO, '.github', 'dependabot.yml'), 'utf8');

// PACT-479 C5, PACT-290 and PACT-489: the pact's own packages and the site's too, each set in one weekly pull request, and athanor in one of its own.
test("dependabot keeps the actions, the pact's packages and the site's current, holding a release back a week", () => {
  assert.deepEqual(uncooled(dependabot()), []);
  const { updates } = readYaml(dependabot());
  assert.deepEqual(updates.map((u: any) => [u['package-ecosystem'], u.directory, u['commit-message'].prefix, u.groups]), [
    ['github-actions', '/', 'chore(deps)', { 'codeql-action': { patterns: ['github/codeql-action/*'] } }],
    ['npm', '/pact/deps', 'chore(deps)', { 'pact-deps': { patterns: ['*'], 'exclude-patterns': ['@mephistopheles4/athanor'] } }],
    ['npm', '/site', 'chore(deps)', { site: { patterns: ['*'] } }],
  ]);
  // No other setting, such as an ignore rule or a limit of no pull requests, can quietly stop an entry.
  for (const u of updates) assert.deepEqual(Object.keys(u).sort(), ['commit-message', 'cooldown', 'directory', 'groups', 'package-ecosystem', 'schedule']);
});

// PACT-479 C5: 14 days, no cooldown, and a kind of release let through early, planted in each entry.
test('dependabot: an entry with another wait, or none, is seen', () => {
  const cooldown = '    cooldown:\n      default-days: 7\n';
  const parts = dependabot().split(cooldown);
  assert.equal(parts.length, 4, 'one cooldown in each of the three entries');
  for (const bad of [cooldown.replace('7', '14'), '', `${cooldown}      semver-patch-days: 1\n`]) {
    ['github-actions', 'npm', 'npm'].forEach((ecosystem, i) =>
      assert.deepEqual(uncooled(parts.slice(1).reduce((src, part, j) => src + (i === j ? bad : cooldown) + part, parts[0])), [ecosystem]));
  }
  const second = dependabot().replace('        - "@mephistopheles4/athanor"\n', '$&        - "yaml"\n');
  assert.notEqual(second, dependabot(), 'the plant changed the file');
  assert.deepEqual(uncooled(second), ['npm'], 'a second package let through early');
});

// #311 C4: on Linux under CI a wrong environment fails the test; anywhere else it skips.
test('skipUnlessLinuxCi fails on Linux under CI and skips elsewhere', () => {
  const skips = [];
  const t = { skip: r => skips.push(r) };
  assert.throws(() => skipUnlessLinuxCi(t, 'why', { platform: 'linux', ci: 'true' }), /Linux CI must run this case, but: why/);
  assert.deepEqual(skips, []);
  skipUnlessLinuxCi(t, 'a', { platform: 'linux', ci: '' });
  skipUnlessLinuxCi(t, 'b', { platform: 'win32', ci: 'true' });
  assert.deepEqual(skips, ['a', 'b']);
  // The call sites use the defaults: the platform and CI of this process.
  const saved = process.env.CI;
  try {
    process.env.CI = 'true';
    assert.throws(() => skipUnlessLinuxCi(t, 'c', { platform: 'linux' }), /Linux CI must run this case/);
    const onLinux = process.platform === 'linux';
    let threw = false;
    try { skipUnlessLinuxCi(t, 'd', { ci: 'true' }); } catch { threw = true; }
    assert.equal(threw, onLinux);
  } finally {
    if (saved === undefined) delete process.env.CI;
    else process.env.CI = saved;
  }
});
