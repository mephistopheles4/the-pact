// PACT-287: the install's agent identity through gh-app-auth. The agent
// gitconfig's text and owner lines, the read-back, the bot as author, the
// environment keys, and the identity step against a fake gh: the pinned
// install and its digest, the key storage, the app and installation checks.
// No case reaches the network, a gh login or a real key: gh, gh-app-auth and
// GitHub's answers are all the fake's, and git runs only on local files.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { core } from './install-modules.mts';
import { literalHomePath } from '../harness-render.mts';
import { findProgram, identityStep, parseStepArgs, strayDataFiles } from '../install-identity.mts';
import { tempDir } from './tree.mts';

const WIN = process.platform === 'win32';
const GH = WIN ? 'C:\\fake-gh\\gh.exe' : '/fake-gh/gh';
const FAILING_GIT = WIN ? 'C:\\fake-git\\git.exe' : '/fake-git/git';
const APP = Object.freeze({ app_id: 4242, slug: 'pact-agent', bot_login: 'pact-agent[bot]', bot_id: 9001 });
const OWNER = Object.freeze({ login: 'Some-Owner', id: 77 });
const FAKE_BINARY = Buffer.from('a stand-in for the gh-app-auth binary\n');
const sha = b => createHash('sha256').update(b).digest('hex');
const slash = p => p.replaceAll('\\', '/');
/** The environment git runs with here: this one, less every GIT_* key, so no outside setting reaches a case. */
const gitBase = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k) && !/^GH_APP_/i.test(k)));
const realGit = findProgram('git', process.env, process.platform);

/** A git run over local files only, with GIT_CONFIG_GLOBAL naming `global`. */
const git = (cwd, global, ...args) => spawnSync(realGit ?? 'git', args, { cwd, encoding: 'utf8', env: { ...gitBase(), GIT_CONFIG_GLOBAL: global, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } });

test('PACT-287 claim 4: the agent gitconfig holds the include, the bot as user, author and committer, signing off, the reset, then one helper for https://github.com by absolute path', () => {
  const binary = WIN ? 'C:\\Users\\o\\AppData\\Local\\GitHub CLI\\extensions\\gh-app-auth\\gh-app-auth.exe' : '/home/o/.local/share/gh/extensions/gh-app-auth/gh-app-auth';
  const text = core.identityGitconfigText({ userHome: WIN ? 'C:\\Users\\o' : '/home/o', binary, app: APP, xdg: true });
  const h = WIN ? 'C:/Users/o' : '/home/o';
  const bot = ['\tname = pact-agent[bot]', '\temail = 9001+pact-agent[bot]@users.noreply.github.com'];
  assert.deepEqual(text.split('\n'), [
    '[include]', `\tpath = ${h}/.gitconfig`, `\tpath = ${h}/.config/git/config`,
    '[user]', ...bot, '[author]', ...bot, '[committer]', ...bot,
    '[commit]', '\tgpgsign = false',
    '[credential]', '\thelper =',
    '[credential "https://github.com"]', `\thelper = "!\\"${slash(binary)}\\" git-credential"`, '\tuseHttpPath = true',
    core.IDENTITY_OWNER_MARKER, '',
  ]);
  // Exactly one helper with a value, under https://github.com only, with no pattern flag.
  assert.equal(text.match(/^\thelper = ./gm)?.length, 1);
  assert.doesNotMatch(text, /--pattern|http:\/\//);
  // Bad cases: a relative path, a quote, a line break.
  for (const bad of ['gh-app-auth', '/x/"y', '/x/y\nz']) assert.throws(() => core.identityGitconfigText({ userHome: '/home/o', binary: bad, app: APP, xdg: false }), /identity-gitconfig|line break|absolute/);
});

test('PACT-287 claim 4: below the marker, credential, url, http and include sections are refused by name, and a credential section for another https host stays', () => {
  const refused = tail => core.identityOwnerLinesRefused(tail);
  assert.deepEqual(refused(''), []);
  assert.deepEqual(refused('[alias]\n\tst = status\n'), []);
  assert.deepEqual(refused('[credential "https://example.org"]\n\thelper = store\n'), []);
  assert.deepEqual(refused('[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n'), ['url']);
  assert.deepEqual(refused('[credential "https://github.com"]\n\thelper = manager\n'), ['credential']);
  assert.deepEqual(refused('[Credential "https://GitHub.com/"]\n\thelper = manager\n'), ['credential']);
  assert.deepEqual(refused('[credential "https://*.com"]\n\thelper = x\n'), ['credential']);
  assert.deepEqual(refused('[credential "https://user@example.org"]\n\thelper = x\n'), ['credential']);
  assert.deepEqual(refused('[credential]\n\thelper = manager\n'), ['credential']);
  assert.deepEqual(refused('[http]\n\tsslVerify = false\n[includeIf "gitdir:~/x/"]\n\tpath = y\n[include]\n\tpath = z\n'), ['http', 'include', 'includeIf']);
  assert.deepEqual(refused('\thelper = manager\n'), ['a key before any section']);
  // By key: core.askPass and core.sshCommand, however spelled, in either form of the section.
  assert.deepEqual(refused('[core]\n\taskPass = /x/ask\n'), ['core.askPass']);
  assert.deepEqual(refused('[CORE]\n\tSSHCommand = ssh -i k\n'), ['core.sshCommand']);
  assert.deepEqual(refused('[core] askpass = /x/ask\n[core]\n\teditor = vi\n'), ['core.askPass']);
  assert.deepEqual(refused('[core]\n\teditor = vi\n[alias]\n\taskpass = !x\n'), []);
  // The names are all a refusal shows: no subsection, no value.
  assert.ok(refused('[url "https://tok@github.com/"]\n\tinsteadOf = x\n').every((n: any) => !n.includes('tok')));
  // The split keeps the owner's lines byte for byte.
  const whole = `${core.identityGitconfigText({ userHome: '/h', binary: '/b/gh-app-auth', app: APP, xdg: false })}[alias]\n\tst = status\n`;
  assert.equal(core.identityGitconfigSplit(whole).owner, '[alias]\n\tst = status\n');
});

test('PACT-287 claim 4: the read-back under the agent environment finds gh-app-auth\'s helper alone for https://github.com, over the owner\'s and the system\'s helpers', { skip: realGit === null && 'no git on PATH' }, t => {
  const home = tempDir(t, 'pact-id-readback-');
  writeFileSync(join(home, '.gitconfig'), '[credential]\n\thelper = owner-store\n[credential "https://github.com"]\n\thelper = owner-github\n');
  const binary = join(home, 'bin', WIN ? 'gh-app-auth.exe' : 'gh-app-auth');
  const cfg = join(home, 'agent.gitconfig');
  const read = () => git(home, cfg, 'config', '-z', '--get-regexp', '^credential\\..*helper$');
  const text = core.identityGitconfigText({ userHome: home, binary, app: APP, xdg: false });
  writeFileSync(cfg, `${text}[credential "https://example.org"]\n\thelper = other-host\n`);
  const r = read();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(core.identityReadBack(r.stdout, core.identityHelper(binary)), null);
  // Bad case: with the reset gone, the owner's helpers run too.
  writeFileSync(cfg, text.replace('[credential]\n\thelper =\n', ''));
  assert.match(String(core.identityReadBack(read().stdout, core.identityHelper(binary))), /does not end in the empty reset/);
  // Bad case: a second github.com helper after the reset.
  writeFileSync(cfg, `${text}[credential "https://github.com"]\n\thelper = again\n`);
  assert.match(String(core.identityReadBack(read().stdout, core.identityHelper(binary))), /2 helper\(s\)/);
});

test('PACT-287 claim 4: with an included file that sets author.name and commit.gpgsign = true, a commit is authored and committed by the bot, unsigned', { skip: realGit === null && 'no git on PATH' }, t => {
  const home = tempDir(t, 'pact-id-author-');
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = The Owner\n\temail = owner@example.invalid\n[author]\n\tname = The Owner\n[committer]\n\tname = The Owner\n[commit]\n\tgpgsign = true\n');
  const cfg = join(home, 'agent.gitconfig');
  writeFileSync(cfg, core.identityGitconfigText({ userHome: home, binary: join(home, 'gh-app-auth'), app: APP, xdg: false }));
  const repo = join(home, 'repo');
  mkdirSync(repo);
  assert.equal(git(repo, cfg, 'init', '-q').status, 0);
  const c = git(repo, cfg, 'commit', '-q', '--allow-empty', '-m', 'probe');
  assert.equal(c.status, 0, c.stderr);
  const log = git(repo, cfg, 'log', '-1', '--format=%an|%ae|%cn|%ce|%GG');
  assert.equal(log.stdout.trim(), 'pact-agent[bot]|9001+pact-agent[bot]@users.noreply.github.com|pact-agent[bot]|9001+pact-agent[bot]@users.noreply.github.com|');
});

test('PACT-287 claim 4: a rewrite of a github.com address in a file the global config includes is counted, never shown', { skip: realGit === null && 'no git on PATH' }, t => {
  assert.equal(core.githubRewritesFromGit('url.git@github.com:.insteadof\nhttps://github.com/\0'), 1);
  assert.equal(core.githubRewritesFromGit('url.ssh://git@github.com/.pushinsteadof\nhttps://GitHub.com/\0'), 1);
  assert.equal(core.githubRewritesFromGit('url.git@example.org:.insteadof\nhttps://example.org/\0alias.insteadof\ngithub.com\0'), 0);
  const home = tempDir(t, 'pact-id-rewrite-');
  const global = join(home, '.gitconfig');
  writeFileSync(join(home, 'more.gitconfig'), '[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n[url "git@example.org:"]\n\tinsteadOf = https://example.org/\n');
  writeFileSync(global, `[include]\n\tpath = ${slash(join(home, 'more.gitconfig'))}\n`);
  const read = () => git(home, global, 'config', '-z', '--global', '--includes', '--get-regexp', '^url\\..*\\.(push)?insteadof$');
  const r = read();
  assert.equal(core.githubRewritesFromGit(r.stdout), 1, r.stderr);
  writeFileSync(global, '');
  assert.equal(core.githubRewritesFromGit(read().stdout), 0);
});

test('PACT-287 claim 5: each harness environment holds exactly the switch\'s keys, with no PATH and no provider key; a stray gh-app-auth key in Codex\'s refuses by name', () => {
  const want = ['GIT_CONFIG_GLOBAL', 'GIT_TERMINAL_PROMPT', 'GCM_INTERACTIVE', 'GIT_ASKPASS', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_APP_AUTH_CONFIG'];
  for (const p of ['claude', 'codex']) {
    const env = core.identityEnvWanted('/h', p);
    assert.deepEqual([...env.keys()], want);
    assert.equal(env.get('GIT_CONFIG_GLOBAL'), `/h/.pact/gh-app-${p}.gitconfig`);
    assert.equal(env.get('GH_APP_AUTH_CONFIG'), `/h/.pact/gh-app-auth/${p}.yml`);
    assert.equal(env.get('GCM_INTERACTIVE'), 'never');
    assert.equal(env.get('GIT_ASKPASS'), '');
    for (const k of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) assert.equal(env.get(k), '');
  }
  assert.equal(core.ghAppAuthConfigPath('/h', 'antigravity'), '/h/.config/gh/extensions/gh-app-auth/config.yml');
  assert.deepEqual(core.strayAppKeys(['GH_APP_AUTH_CONFIG', 'GH_APP_TEST_KEY', 'gh_app_auth_config', 'GH_TOKEN']), ['GH_APP_TEST_KEY', 'gh_app_auth_config']);
  // Codex: a GH_APP_* key in its set table refuses, naming the key and never its value.
  const toml = '[shell_environment_policy.set]\nGH_APP_TEST_KEY = "a-value-never-shown"\n';
  const plan = core.codexEnvPlan(toml, { on: true, recorded: {}, wanted: core.identityEnvWanted('/h', 'codex') });
  assert.equal(plan.refusal?.rule, 'identity-env-app-key');
  assert.match(plan.refusal.why, /GH_APP_TEST_KEY/);
  assert.doesNotMatch(plan.refusal.why, /a-value-never-shown/);
  // An older install's PATH and provider key, still as recorded, go on the next plan.
  const live = new Map([['env', new Map([['PATH', 'old'], ['PACT_GH_PROVIDER', 'claude']])]]);
  const next = core.identityEnvPlan(live, true, { PATH: 'old', PACT_GH_PROVIDER: 'claude' }, core.identityEnvWanted('/h', 'claude'));
  assert.deepEqual(next.drop.sort(), ['PACT_GH_PROVIDER', 'PATH']);
  assert.deepEqual([...next.set.keys()], want);
});

test('PACT-287 claim 5: under the agent environment, an askpass program the owner\'s config names never runs, and git asks nothing', { skip: realGit === null && 'no git on PATH' }, t => {
  const home = tempDir(t, 'pact-id-askpass-');
  const program = join(home, 'ask.sh');
  writeFileSync(program, `#!/bin/sh\necho ran > "${slash(join(home, 'ran'))}"\necho someone\n`, { mode: 0o755 });
  const cfg = join(home, 'agent.gitconfig');
  writeFileSync(cfg, `[core]\n\taskPass = ${slash(program)}\n[credential]\n\thelper =\n`);
  const fill = askpass => spawnSync(realGit ?? 'git', ['credential', 'fill'], { cwd: home, input: 'protocol=https\nhost=example.invalid\n\n', encoding: 'utf8', env: { ...gitBase(), GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', SSH_ASKPASS: '', ...askpass } });
  const agent = fill({ GIT_ASKPASS: core.identityEnvWanted(home).get('GIT_ASKPASS') });
  assert.notEqual(agent.status, 0);
  assert.equal(existsSync(join(home, 'ran')), false, 'no askpass program ran');
  // Bad case: without the key, the owner's program runs.
  fill({});
  assert.equal(existsSync(join(home, 'ran')), true);
});

test('PACT-507 C4: git settings another program put in the environment, through either variable, reach git no more once the install\'s keys are laid over them', { skip: realGit === null && 'no git on PATH' }, t => {
  const home = tempDir(t, 'pact-id-foreign-');
  const binary = join(home, 'bin', WIN ? 'gh-app-auth.exe' : 'gh-app-auth');
  const wanted = core.identityEnvWanted(home, 'codex');
  const cfg = String(wanted.get('GIT_CONFIG_GLOBAL'));
  mkdirSync(dirname(cfg), { recursive: true });
  writeFileSync(cfg, core.identityGitconfigText({ userHome: home, binary, app: APP, xdg: false }));
  const HELPER = 'credential.https://github.com.helper';
  const foreign = {
    GIT_CONFIG_COUNT: { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: HELPER, GIT_CONFIG_VALUE_0: 'foreign', GIT_CONFIG_KEY_1: 'user.email', GIT_CONFIG_VALUE_1: 'foreign@example.invalid' },
    GIT_CONFIG_PARAMETERS: { GIT_CONFIG_PARAMETERS: `'${HELPER}=foreign' 'user.email=foreign@example.invalid'` },
  };
  const reads = env => {
    const run = (...args) => spawnSync(realGit ?? 'git', args, { cwd: home, encoding: 'utf8', timeout: 60000, env });
    const helpers = run('config', '-z', '--get-regexp', '^credential\\..*helper$');
    assert.equal(helpers.status, 0, helpers.stderr);
    return { helpers: core.identityReadBack(helpers.stdout, core.identityHelper(binary)), email: run('config', 'user.email').stdout.trim() };
  };
  for (const [name, inherited] of Object.entries(foreign)) {
    const laid = keys => ({ ...gitBase(), HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: '1', ...inherited, ...Object.fromEntries(keys) });
    assert.deepEqual(reads(laid(wanted)), { helpers: null, email: '9001+pact-agent[bot]@users.noreply.github.com' }, name);
    // Bad case: with the key that blanks it left out, git reads the foreign helper and email.
    const without = reads(laid([...wanted].filter(([k]) => k !== name)));
    assert.match(String(without.helpers), /2 helper\(s\)/, name);
    assert.equal(without.email, 'foreign@example.invalid', name);
  }
});

test('PACT-287: the setup command fills the pinned owner\'s pattern, and Antigravity\'s names no variable', () => {
  const lines = core.identitySetupLines('claude', 'Some-Owner');
  assert.equal(lines.length, 2);
  for (const l of lines) assert.match(l, / --patterns github\.com\/some-owner\/ --name <app slug>/);
  assert.match(lines[0], /GH_APP_AUTH_CONFIG=~\/\.pact\/gh-app-auth\/claude\.yml gh app-auth setup /);
  assert.match(lines[1], /\$env:GH_APP_AUTH_CONFIG = "\$HOME\/\.pact\/gh-app-auth\/claude\.yml"; gh app-auth setup .*; Remove-Item Env:GH_APP_AUTH_CONFIG$/);
  const ag = core.identitySetupLines('antigravity', null);
  assert.equal(ag.length, 1);
  assert.doesNotMatch(ag[0], /GH_APP_AUTH_CONFIG/);
  assert.match(ag[0], /github\.com\/<owner>\//);
});

test('PACT-287 claim 2: the pin holds exactly six assets, each a 64-digit lower-case sha256, named for each OS and CPU', () => {
  assert.deepEqual(Object.keys(core.GH_APP_AUTH_DIGESTS).sort(), ['darwin-amd64', 'darwin-arm64', 'linux-amd64', 'linux-arm64', 'windows-amd64', 'windows-arm64']);
  for (const [asset, digest] of Object.entries(core.GH_APP_AUTH_DIGESTS)) assert.match(String(digest), /^[0-9a-f]{64}$/, asset);
  const names = [];
  for (const platform of ['win32', 'darwin', 'linux']) for (const arch of ['x64', 'arm64']) names.push(core.ghAppAuthAsset(platform, arch));
  assert.deepEqual(names, ['windows-amd64', 'windows-arm64', 'darwin-amd64', 'darwin-arm64', 'linux-amd64', 'linux-arm64']);
  assert.equal(core.ghAppAuthAsset('freebsd', 'x64'), null);
});

type WorldOpts = {
  platform?: string; provider?: string; clone?: string | null; env?: Record<string, string> | ((home: string) => Record<string, string>);
  /** What is on the machine. */
  gh?: (home: string) => string; noGh?: boolean; gitFails?: boolean; noBus?: boolean; config?: boolean; installed?: string | boolean; installPins?: boolean; removeFails?: boolean;
  bytes?: any; digests?: Record<string, string>; source?: string; entries?: (app: any) => any[]; pats?: any;
  /** What GitHub answers. */
  idOnGitHub?: number; appOwner?: any; events?: string[]; permissions?: Record<string, string>; user?: any; installReadFails?: boolean; selection?: string;
};

/**
 * A home, a gh data folder and a fake gh for the identity step. `opts` sets what the fake's gh, gh-app-auth and
 * GitHub answer, and `opts.gh(home)` where the step finds gh; `calls` records each gh call's arguments and environment.
 */
function world(t, opts: WorldOpts = {}) {
  const home = tempDir(t, 'pact-id-step-');
  const platform = opts.platform ?? process.platform;
  const data = join(home, 'gh-data');
  const ext = join(data, 'extensions', 'gh-app-auth');
  const binary = join(ext, platform === 'win32' ? 'gh-app-auth.exe' : 'gh-app-auth');
  const provider = opts.provider ?? 'claude';
  const gh = opts.gh?.(home) ?? GH;
  const cfgRel = core.ghAppAuthConfigRel(provider);
  if (opts.config !== false) {
    mkdirSync(join(home, ...cfgRel.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(home, ...cfgRel.split('/')), 'version: "1"\n');
  }
  const bytes = opts.bytes ?? FAKE_BINARY;
  const putInstall = pinned => {
    mkdirSync(ext, { recursive: true });
    writeFileSync(binary, bytes);
    writeFileSync(join(ext, 'manifest.yml'), `owner: AmadeusITGroup\nname: gh-app-auth\nhost: github.com\ntag: v0.2.0\nispinned: ${pinned}\npath: ${binary}\n`);
  };
  if (opts.installed) putInstall(opts.installed === 'pinned');
  const app = { name: APP.slug, app_id: APP.app_id, installation_id: 77, private_key_source: opts.source ?? 'keyring', patterns: ['github.com/some-owner/'], priority: 5 };
  const answers = {
    [`users/${encodeURIComponent(APP.bot_login)}`]: { login: APP.bot_login, id: APP.bot_id, type: 'Bot' },
    [`apps/${APP.slug}`]: { id: opts.idOnGitHub ?? APP.app_id, slug: APP.slug, owner: opts.appOwner === undefined ? OWNER : opts.appOwner, events: opts.events ?? [], permissions: opts.permissions ?? { contents: 'write', pull_requests: 'write', metadata: 'read' } },
    ...(opts.user === undefined ? {} : { user: opts.user }),
  };
  const calls = [];
  const out = [];
  const done = (stdout, status = 0) => ({ status, stdout, stderr: '' });
  const run = (cmd, args, { env, cwd }): any => {
    if (cmd === FAILING_GIT) return calls.push({ args: [...args], env, git: true }), done('', 1);
    if (cmd !== gh) return spawnSync(cmd, args, { env, cwd, encoding: 'utf8' });
    calls.push({ args: [...args], env });
    const [a, b] = args;
    if (a === 'extension' && b === 'install') return putInstall(opts.installPins ?? true), done('');
    if (a === 'extension' && b === 'remove') return opts.removeFails ? done('', 1) : (rmSync(ext, { recursive: true, force: true }), done(''));
    if (a === 'app-auth' && b === 'list') return done(JSON.stringify({ github_apps: opts.entries?.(app) ?? [app], pats: opts.pats ?? null }));
    if (a === 'app-auth' && b === 'exec') calls.at(-1).config = readFileSync(core.ghAppAuthConfigPath(home, provider), 'utf8');
    if (a === 'app-auth' && b === 'exec') return opts.installReadFails ? done('', 1) : done(JSON.stringify({ total_count: 1, repository_selection: opts.selection ?? 'selected', repositories: [] }));
    if (a === 'api' && Object.hasOwn(answers, b)) return done(JSON.stringify(answers[b]));
    return done('', 1);
  };
  const env = { ...gitBase(), ...(typeof opts.env === 'function' ? opts.env(home) : opts.env ?? {}), HOME: home, USERPROFILE: home, GH_DATA_DIR: data, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/fake' };
  if (opts.noBus) delete env.DBUS_SESSION_BUS_ADDRESS;
  const asset = core.ghAppAuthAsset(platform, process.arch);
  const step = () => identityStep({
    home, provider, env, platform, run, clone: opts.clone ?? null,
    realpath: p => (p === GH ? p : realpathSync(p)),
    find: name => (name === 'gh' ? (opts.noGh ? null : gh) : name === 'git' && opts.gitFails ? FAILING_GIT : findProgram(name, process.env, process.platform)),
    out: l => out.push(l),
    digests: opts.digests ?? { [asset]: sha(FAKE_BINARY) },
  });
  return { home, ext, binary, calls, out, answers, step, gh: (...a) => calls.filter(c => a.every((w, i) => c.args[i] === w)) };
}

/** A refusal the step printed: exit 1, its REFUSED line naming `rule`'s words, then that rule's NEXT line. */
function refusedWith(w, code, rule, says?) {
  assert.equal(code, 1, w.out.join('\n'));
  const at = w.out.findIndex(l => l.startsWith('REFUSED: '));
  assert.ok(at >= 0, w.out.join('\n'));
  if (says) assert.match(w.out[at], says, w.out.join('\n'));
  assert.equal(w.out[at + 1], core.nextFor(rule), w.out.join('\n'));
}

test('PACT-287 claim 2: the step installs gh-app-auth pinned, checks its digest and the app, writes the pin and the gitconfig, and reads the helper back', { skip: realGit === null && 'no git on PATH' }, t => {
  const w = world(t);
  // A temp file left by an earlier run is replaced, never written through.
  mkdirSync(join(w.home, '.pact'), { recursive: true });
  writeFileSync(join(w.home, '.pact', 'gh-app-claude.gitconfig.pact-tmp'), 'left over\n');
  const code = w.step();
  assert.equal(code, 0, w.out.join('\n'));
  assert.deepEqual(w.gh('extension', 'install')[0].args, ['extension', 'install', 'AmadeusITGroup/gh-app-auth', '--pin', 'v0.2.0']);
  assert.equal(w.gh('extension', 'remove').length, 0);
  assert.equal(existsSync(join(w.home, '.pact', 'gh-app-claude.gitconfig.pact-tmp')), false);
  assert.deepEqual(JSON.parse(readFileSync(join(w.home, '.pact', 'github.json'), 'utf8')), { owner: OWNER, apps: { claude: APP } });
  const cfg = readFileSync(join(w.home, '.pact', 'gh-app-claude.gitconfig'), 'utf8');
  assert.equal(cfg, core.identityGitconfigText({ userHome: w.home, binary: w.binary, app: APP, xdg: false }));
  // The record the guard checks: the sha256 of the gitconfig's pact part and of the gh-app-auth config; and the paths of gh and gh-app-auth, which the poster runs.
  const sha = data => createHash('sha256').update(data).digest('hex');
  const recorded = { gitconfig: sha(core.identityGitconfigSplit(cfg).pact), config: sha(readFileSync(core.ghAppAuthConfigPath(w.home, 'claude'))) };
  assert.deepEqual(JSON.parse(readFileSync(join(w.home, ...core.IDENTITY_RECORD_REL.split('/')), 'utf8')), { claude: recorded, programs: { gh: GH, 'gh-app-auth': w.binary } });
  // gh-app-auth runs with the provider's config and no other GH_APP_* key; the installation read finds no gh login.
  const list = w.gh('app-auth', 'list')[0];
  assert.equal(list.env.GH_APP_AUTH_CONFIG, core.ghAppAuthConfigPath(w.home, 'claude'));
  const exec = w.gh('app-auth', 'exec')[0];
  assert.deepEqual(exec.args.slice(0, 6), ['app-auth', 'exec', '--repo', 'github.com/Some-Owner/the-pact', '--', 'gh']);
  assert.equal(exec.env.GH_CONFIG_DIR, core.ghConfigDir(w.home));
  for (const k of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) assert.equal(exec.env[k], '');
  // A second run keeps the owner's lines below the marker, and an existing pinned install is not reinstalled.
  writeFileSync(join(w.home, '.pact', 'gh-app-claude.gitconfig'), `${cfg}[credential "https://example.org"]\n\thelper = store\n`);
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.equal(w.gh('extension', 'install').length, 1);
  assert.match(readFileSync(join(w.home, '.pact', 'gh-app-claude.gitconfig'), 'utf8'), /\[credential "https:\/\/example\.org"\]\n\thelper = store\n$/);
  // The owner's lines are outside the pact part, so the record is the same.
  assert.deepEqual(JSON.parse(readFileSync(join(w.home, ...core.IDENTITY_RECORD_REL.split('/')), 'utf8')), { claude: recorded, programs: { gh: GH, 'gh-app-auth': w.binary } });
});

// PACT-287 claim 2: the poster runs gh only as a regular file, so a gh found through a link, as a package manager installs it, is recorded as the file it leads to.
test('PACT-287 claim 2: the step records a linked gh as the file the link leads to', { skip: realGit === null && 'no git on PATH' }, t => {
  const target = home => join(home, 'cellar', WIN ? 'gh.exe' : 'gh');
  const link = home => join(home, 'bin', WIN ? 'gh.exe' : 'gh');
  const w = world(t, { gh: link });
  mkdirSync(dirname(target(w.home)), { recursive: true });
  mkdirSync(dirname(link(w.home)), { recursive: true });
  writeFileSync(target(w.home), '');
  try {
    symlinkSync(target(w.home), link(w.home), 'file');
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return t.skip('this account may not make a link here');
    throw e;
  }
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.ok(w.gh('app-auth', 'list').length > 0, 'the step ran gh through the link');
  const record = JSON.parse(readFileSync(join(w.home, ...core.IDENTITY_RECORD_REL.split('/')), 'utf8'));
  assert.equal(record.programs.gh, realpathSync(target(w.home)));
  assert.notEqual(record.programs.gh, link(w.home));
});

test('PACT-287 claim 2, bad cases: a wrong digest is removed and refused, an unpinned install is removed and reinstalled pinned, a missing gh refuses', t => {
  const wrong = world(t, { bytes: Buffer.from('not the pinned release\n') });
  const agentCfg = join(wrong.home, '.pact', 'gh-app-claude.gitconfig');
  mkdirSync(dirname(agentCfg), { recursive: true });
  writeFileSync(agentCfg, core.identityGitconfigText({ userHome: wrong.home, binary: wrong.binary, app: APP, xdg: false }));
  refusedWith(wrong, wrong.step(), 'identity-digest', /does not match the sha256 pinned/);
  assert.equal(wrong.gh('extension', 'remove').length, 1);
  assert.equal(existsSync(wrong.ext), false);
  assert.equal(readFileSync(agentCfg, 'utf8'), core.IDENTITY_GITCONFIG_PLACEHOLDER, 'the agent gitconfig names no helper');

  const stuck = world(t, { bytes: Buffer.from('not the pinned release\n'), removeFails: true });
  refusedWith(stuck, stuck.step(), 'identity-digest-remove', /gh could not remove it\.$/);
  assert.equal(readFileSync(join(stuck.home, '.pact', 'gh-app-claude.gitconfig'), 'utf8'), core.IDENTITY_GITCONFIG_PLACEHOLDER);

  const unpinned = world(t, { installed: 'unpinned', digests: {} });
  refusedWith(unpinned, unpinned.step(), 'identity-digest-unpinned');
  assert.deepEqual(unpinned.calls.map(c => c.args.slice(0, 2).join(' ')), ['extension remove', 'extension install']);
  assert.match(readFileSync(join(unpinned.ext, 'manifest.yml'), 'utf8'), /^ispinned: true$/m);

  const stays = world(t, { installPins: false });
  refusedWith(stays, stays.step(), 'identity-manifest');

  const noGh = world(t, { noGh: true });
  refusedWith(noGh, noGh.step(), 'identity-gh-missing', /needs GitHub CLI \(gh\)/);
  assert.equal(noGh.calls.length, 0);
});

test('PACT-293: strayDataFiles reports a link in the data folder, a link at a known name included, and never enters a folder link', { timeout: 60_000 }, t => {
  const home = tempDir(t);
  const data = join(home, ...core.GH_APP_AUTH_DATA_REL.split('/'));
  const outside = join(home, 'outside');
  mkdirSync(data, { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(outside, 'inner.txt'), '');
  // A junction needs no privilege on Windows; a file link may, so it is checked where it can be made.
  symlinkSync(outside, join(data, 'dirlink'), process.platform === 'win32' ? 'junction' : 'dir');
  let fileLink = true;
  try {
    symlinkSync(join(outside, 'inner.txt'), join(data, 'config.yml'), 'file');
  } catch (e) {
    if (process.platform !== 'win32' || e.code !== 'EPERM') throw e;
    fileLink = false;
  }
  const want = [...(fileLink ? [`${core.GH_APP_AUTH_DATA_REL}/config.yml`] : []), `${core.GH_APP_AUTH_DATA_REL}/dirlink`];
  assert.deepEqual(strayDataFiles(home), want);
});

test('PACT-287 claim 3: a key outside the keyring, a stray file in gh-app-auth\'s data folder, and a Linux session with no Secret Service refuse; a stray file is named, never read', t => {
  const file = world(t, { source: 'filesystem' });
  refusedWith(file, file.step(), 'identity-key-storage');

  const stray = world(t);
  const deep = join(stray.home, ...core.GH_APP_AUTH_DATA_REL.split('/'), 'sub', 'stray.txt');
  mkdirSync(join(deep, '..'), { recursive: true });
  writeFileSync(deep, 'CONTENT-NEVER-SHOWN');
  writeFileSync(join(stray.home, ...core.GH_APP_AUTH_DATA_REL.split('/'), 'config.yml'), 'version: "1"\n');
  assert.deepEqual(strayDataFiles(stray.home), [`${core.GH_APP_AUTH_DATA_REL}/sub/stray.txt`]);
  refusedWith(stray, stray.step(), 'identity-stray-file', /~\/\.config\/gh\/extensions\/gh-app-auth\/sub\/stray\.txt/);
  assert.ok(!stray.out.join('\n').includes('CONTENT-NEVER-SHOWN'));
  assert.equal(existsSync(join(stray.home, '.pact', 'github.json')), false, 'nothing is written');

  const linux = world(t, { platform: 'linux', noBus: true, digests: { [core.ghAppAuthAsset('linux', process.arch)]: sha(FAKE_BINARY) } });
  refusedWith(linux, linux.step(), 'identity-keyring-linux');
});

test('PACT-287 claim 5: a gh-app-auth key in the apply\'s own environment warns by name, never its value, and never reaches gh-app-auth', { skip: realGit === null && 'no git on PATH' }, t => {
  const w = world(t, { env: { GH_APP_TEST_KEY: 'value-never-shown' } });
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.ok(w.out.some(l => /^WARN: your environment sets GH_APP_TEST_KEY;/.test(l)), w.out.join('\n'));
  assert.ok(!w.out.join('\n').includes('value-never-shown'));
  for (const c of w.calls.filter(c => c.args[0] === 'app-auth')) assert.deepEqual(Object.keys(c.env).filter(k => /^GH_APP_/i.test(k)), ['GH_APP_AUTH_CONFIG']);
});

test('PACT-309: the gh-app-auth config path the install writes for a harness is no warning, from any provider\'s step; another path still is', { skip: realGit === null && 'no git on PATH' }, t => {
  const win = (p: string) => (process.platform === 'win32' ? p.replaceAll('/', '\\').toUpperCase() : p);
  const own = world(t, { provider: 'codex', env: home => ({ GH_APP_AUTH_CONFIG: win(core.ghAppAuthConfigPath(home, 'claude')) }) });
  assert.equal(own.step(), 0, own.out.join('\n'));
  assert.ok(!own.out.some(l => l.includes('GH_APP_AUTH_CONFIG;')), own.out.join('\n'));
  const other = world(t, { env: home => ({ GH_APP_AUTH_CONFIG: `${home}/elsewhere.yml` }) });
  assert.equal(other.step(), 0, other.out.join('\n'));
  assert.ok(other.out.some(l => /^WARN: your environment sets GH_APP_AUTH_CONFIG;/.test(l)), other.out.join('\n'));
});

test('PACT-287 claim 19: the step refuses an app whose owner GitHub doesn\'t name, one with an event or another id, and a config with a second app or a token', t => {
  for (const [opts, rule, says] of [
    [{ appOwner: null }, 'identity-read'],
    [{ events: ['push'] }, 'identity-app-events'],
    [{ idOnGitHub: 5 }, 'identity-app-id', /app id|app's id/],
    [{ pats: [{}] }, 'identity-config', /exactly one app and nothing else/],
    [{ entries: app => [app, { ...app, app_id: 5 }] }, 'identity-config'],
    [{ entries: app => [app, { ...app, private_key_source: 'filesystem' }] }, 'identity-key-storage'],
  ] satisfies [WorldOpts, string, RegExp?][]) {
    const w = world(t, opts);
    refusedWith(w, w.step(), rule, says);
    assert.equal(existsSync(join(w.home, '.pact', 'github.json')), false, rule);
  }
});

test('PACT-287 decision 253: for Codex the step writes its rules file, which runs the app\'s gh form and git\'s writes outside the sandbox', { skip: realGit === null && 'no git on PATH' }, t => {
  const w = world(t, { provider: 'codex' });
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.equal(readFileSync(join(w.home, ...core.CODEX_IDENTITY_RULES_REL.split('/')), 'utf8'), core.codexIdentityRulesText());
  // Every program a rule allows is held to its plain name.
  const lines = core.codexIdentityRulesText().split('\n');
  const programs = lines.flatMap(l => /^ {4}pattern = \["([^"]+)"/.exec(l)?.[1] ?? []);
  assert.deepEqual(programs, ['gh', 'git']);
  for (const p of programs) assert.ok(lines.includes(`host_executable(name = "${p}", paths = [])`), p);
  assert.ok(w.out.some(l => l.includes(`: wrote ~/${core.CODEX_IDENTITY_RULES_REL};`)), w.out.join('\n'));
  assert.equal(existsSync(join(world(t).home, ...core.CODEX_IDENTITY_RULES_REL.split('/'))), false, 'not for another provider');
});

test('PACT-287 decision 253: for Antigravity the step sets its two grants, drops those naming gh-app.mjs, keeps the owner\'s grants and keys as Antigravity wrote them, and refuses a config it can\'t read', { skip: realGit === null && 'no git on PATH' }, t => {
  const w = world(t, { provider: 'antigravity' });
  const file = join(w.home, ...core.ANTIGRAVITY_CONFIG_REL.split('/'));
  const stale = ['command(node C:/Users/x/.pact/tools/gh-app.mjs)', 'command(unsandboxed(regex:node C:/Users/x/\\.pact/tools/gh-app\\.mjs gh --provider antigravity [^;&|`$()]+))'];
  const mine = ['read_url(github.com)', 'command(regex:^a&b$)'];
  mkdirSync(dirname(file), { recursive: true });
  const before = JSON.stringify({ plugins: { p: { v: 1 } }, userSettings: { globalPermissionGrants: { allow: [mine[0], ...stale, mine[1]], deny: ['x'] }, other: true } }, null, 2).replace(/&/g, '\\u0026');
  writeFileSync(file, before);
  assert.equal(w.step(), 0, w.out.join('\n'));
  const text = readFileSync(file, 'utf8');
  const doc = JSON.parse(text);
  const literal = literalHomePath(w.home, '.pact/gh-app-antigravity.gitconfig', process.platform);
  assert.deepEqual(doc.userSettings.globalPermissionGrants.allow, [...mine, ...core.antigravityIdentityGrants(literal.isLiteral ? literal.text : null)]);
  // The git grant runs push, fetch or pull right after the form, and nothing else.
  // The gh grant takes the form with `--` bare or double-quoted, the way Codex on Windows needs it.
  const ghGrant = new RegExp(core.antigravityIdentityGrants(null)[0].slice('command(regex:'.length, -1));
  for (const dash of ['--', '"--"']) assert.ok(ghGrant.test(`gh app-auth exec --repo github.com/some-owner/r ${dash} gh pr list`), dash);
  // It takes any one repository, whoever owns it, and nothing but one repository.
  assert.ok(ghGrant.test('gh app-auth exec --repo github.com/some-org/r -- gh pr list'));
  for (const repo of ['some-org', 'some-org/r/x', 'some-org/r;x', '../r']) assert.equal(ghGrant.test(`gh app-auth exec --repo github.com/${repo} -- gh pr list`), false, repo);
  assert.equal(ghGrant.test("gh app-auth exec --repo github.com/some-owner/r '-' gh pr list"), false);
  const gitGrant = new RegExp(core.antigravityIdentityGrants('/h/g')[1].slice('command(regex:'.length, -1));
  for (const ok of ['push origin x', 'fetch', 'pull --rebase']) assert.ok(gitGrant.test(`git -c "include.path=/h/g" ${ok}`), ok);
  for (const no of ['commit -m x', 'status', '-C x push', 'pushx']) assert.equal(gitGrant.test(`git -c "include.path=/h/g" ${no}`), false, no);
  assert.deepEqual([doc.plugins, doc.userSettings.globalPermissionGrants.deny, doc.userSettings.other], [{ p: { v: 1 } }, ['x'], true]);
  assert.ok(!text.includes('&') && text.includes('\\u0026'), 'escaped as Antigravity writes it');
  assert.ok(w.out.some(l => /removed 2 grant\(s\) for the retired gh-app\.mjs; Antigravity reads its grants when a session starts, so restart open Antigravity sessions$/.test(l)), w.out.join('\n'));
  const cliFile = join(w.home, ...core.AG_CLI_SETTINGS.split('/'));
  assert.equal(existsSync(cliFile), false, 'does not create settings.json when ~/.gemini/antigravity-cli is absent');
  mkdirSync(dirname(cliFile), { recursive: true });
  assert.equal(w.step(), 0, w.out.join('\n'));
  const cliText1 = readFileSync(cliFile, 'utf8');
  assert.deepEqual(JSON.parse(cliText1).permissions.allow, core.antigravityIdentityGrants(literal.isLiteral ? literal.text : null));
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.equal(readFileSync(file, 'utf8'), text, 'a second run changes nothing');
  assert.equal(readFileSync(cliFile, 'utf8'), cliText1, 'a second run keeps settings.json stable');
  // Symlink preservation: writing through a symlink updates the target and keeps the link.
  const targetFile = join(w.home, 'real-ag-settings.json');
  rmSync(cliFile);
  writeFileSync(targetFile, JSON.stringify({ model: 'keep' }));
  let linked = false;
  try {
    symlinkSync(targetFile, cliFile);
    linked = true;
  } catch {
    linked = false;
  }
  if (linked) {
    assert.equal(w.step(), 0, w.out.join('\n'));
    assert.equal(lstatSync(cliFile).isSymbolicLink(), true, 'symlink preserved');
    assert.equal(JSON.parse(readFileSync(targetFile, 'utf8')).model, 'keep');
    assert.deepEqual(JSON.parse(readFileSync(targetFile, 'utf8')).permissions.allow, core.antigravityIdentityGrants(literal.isLiteral ? literal.text : null));
    rmSync(cliFile);
  }
  // Invalid JSON in settings.json leaves it untouched with a warning.
  writeFileSync(cliFile, '{ not json');
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.equal(readFileSync(cliFile, 'utf8'), '{ not json');
  assert.ok(w.out.some(l => l.includes('WARN:') && l.includes(core.AG_CLI_SETTINGS)), w.out.join('\n'));
  writeFileSync(file, '{ not json');
  refusedWith(w, w.step(), 'identity-antigravity-config', /is not a JSON object the install reads\.$/);
});

// PACT-370: canonical command(regex:^...$) rules, hand-copied takeover without duplicates,
// selective removal from settings.json (leaving owner rules, deny, ask, and other keys), BOM stripping, and invalid JSON.
test('PACT-370: antigravitySettingsAllowNext and antigravityGrantsNext take over hand-copied rules, strip BOM, preserve other keys, and delete empty permissions', () => {
  const posterPath = 'C:/Users/alice/.pact/tools/poster.mjs';
  const gitconfigPath = 'C:/Users/alice/.pact/gh-app-antigravity.gitconfig';
  const [ghRule, gitRule] = core.antigravityIdentityGrants(gitconfigPath);
  const [posterRule] = core.antigravityPosterGrant(posterPath);
  assert.ok(ghRule.startsWith('command(regex:^gh app-auth exec ') && ghRule.endsWith('$)'), ghRule);
  assert.ok(gitRule.startsWith('command(regex:^git -c ') && gitRule.endsWith('$)'), gitRule);
  assert.ok(posterRule.startsWith('command(regex:^node ') && posterRule.endsWith('$)'), posterRule);
  const posterRe = new RegExp(posterRule.slice('command(regex:'.length, -1));
  assert.equal(posterRe.test(`node ${posterPath} issue-comment --post /tmp/p.json`), true);
  assert.equal(posterRe.test(`node ${posterPath} schema`), true);
  assert.equal(posterRe.test(`node ${posterPath} schema; echo hi`), false);
  assert.equal(posterRe.test(`echo hi && node ${posterPath} schema`), false);

  const ownerAthanor = 'command(regex:^athanor run changed$)';
  const ownerPlain = 'command(node C:/Users/alice/.pact/tools/poster.mjs)';
  const oldUnsandboxedGh = 'command(unsandboxed(regex:^gh app-auth exec --repo github\\.com/some-owner/[A-Za-z0-9._-]+ (?:--|"--") gh [^;&|`$()<>\\r\\n]+$))';
  const oldUnsandboxedGit = 'command(unsandboxed(regex:^git -c "include\\.path=C:/Users/alice/\\.pact/gh-app-antigravity\\.gitconfig" (?:fetch|pull|push)(?: [^;&|`$()<>\\r\\n]+)?$))';
  const oldPosterVariant1 = 'command(unsandboxed(regex:node C:/Users/alice/\\.pact/tools/poster\\.mjs [^;&|`$()]+))';
  const oldPosterVariant2 = 'command(regex:^node C:/Users/alice/\\.pact/tools/poster\\.mjs (schema|[a-z-]+ [^;&|<>`$\\r\\n]+)$)';

  // Hand-copied canonical rules in settings.json stay untouched with zero duplicates.
  const exactCli = `\uFEFF${JSON.stringify({ model: 'x', permissions: { allow: [ownerAthanor, ghRule, gitRule, posterRule], deny: ['d'], ask: ['a'] } }, null, 2)}\n`;
  assert.equal(core.antigravitySettingsAllowNext(exactCli, [ghRule, gitRule], core.isIdentityGrant)?.changed, false);
  assert.equal(core.antigravitySettingsAllowNext(exactCli, [posterRule], core.isPosterGrant)?.changed, false);

  // Old/duplicate variants (including backslash poster path & duplicate gh) are normalized with no duplicates; plain owner rules stay.
  const ownerPlainGh = 'command(gh pr list)';
  const dupGh = 'command(regex:^gh app-auth exec --repo github\\.com/some-owner/[A-Za-z0-9._-]+ (?:--|"--") gh [^;&|`$()<>\\r\\n]+$)';
  const backslashPoster = 'command(regex:^node C:\\\\Users\\\\alice\\\\.pact\\\\tools\\\\poster\\.mjs [^;&|`$()<>\\r\\n]+$)';
  const messyConfig = `\uFEFF${JSON.stringify({ userSettings: { globalPermissionGrants: { allow: [ownerPlain, ownerPlainGh, oldUnsandboxedGh, dupGh, oldUnsandboxedGit, oldPosterVariant1, oldPosterVariant2, backslashPoster] } } }, null, 2)}\n`;
  const c1 = core.antigravityGrantsNext(messyConfig, [ghRule, gitRule], core.isIdentityGrant);
  assert.equal(c1?.changed, true);
  const c2 = core.antigravityGrantsNext(c1.text, [posterRule], core.isPosterGrant);
  assert.equal(c2?.changed, true);
  assert.deepEqual(JSON.parse(c2.text).userSettings.globalPermissionGrants.allow, [ownerPlain, ownerPlainGh, ghRule, gitRule, posterRule]);

  // Removing all pact rules leaves only owner rules and other keys intact.
  const r1 = core.antigravitySettingsAllowNext(exactCli, [], core.isIdentityGrant);
  assert.equal(r1?.changed, true);
  const r2 = core.antigravitySettingsAllowNext(r1.text, [], core.isPosterGrant);
  assert.equal(r2?.changed, true);
  assert.deepEqual(JSON.parse(r2.text), { model: 'x', permissions: { allow: [ownerAthanor], deny: ['d'], ask: ['a'] } });

  // Removing the last allow rule while deny remains deletes allow but keeps permissions.deny.
  const withDeny = JSON.stringify({ model: 'x', permissions: { allow: [posterRule], deny: ['d'] } }, null, 2);
  const rDeny = core.antigravitySettingsAllowNext(withDeny, [], core.isPosterGrant);
  assert.equal(rDeny?.changed, true);
  assert.deepEqual(JSON.parse(rDeny.text), { model: 'x', permissions: { deny: ['d'] } });

  // Removing the last rule deletes empty allow and empty permissions, keeping other top-level keys.
  const onlyPact = JSON.stringify({ model: 'x', permissions: { allow: [posterRule] } }, null, 2);
  const r3 = core.antigravitySettingsAllowNext(onlyPact, [], core.isPosterGrant);
  assert.equal(r3?.changed, true);
  assert.deepEqual(JSON.parse(r3.text), { model: 'x' });

  // Invalid JSON fails closed (returns null).
  assert.equal(core.antigravitySettingsAllowNext('{ bad json', [posterRule], core.isPosterGrant), null);
  assert.equal(core.antigravityGrantsNext('{ bad json', [posterRule], core.isPosterGrant), null);
});

// PACT-372: gh, git and poster allow rules accept parentheses only inside matching straight quotes,
// keep forbidden shell characters and pseudo-quoting rejected, stay RE2-safe (no lookahead or \u escapes),
// replace prior rules in both config files without duplicates, and remove cleanly.
test('PACT-372: antigravity allow rules accept quoted parentheses, reject unquoted/pseudo-quoted ones and forbidden chars, and replace old rules', () => {
  const gitconfigPath = 'C:/Users/alice/.pact/gh-app-antigravity.gitconfig';
  const posterPath = 'C:/Users/alice/.pact/tools/poster.mjs';
  const [ghRule, gitRule] = core.antigravityIdentityGrants(gitconfigPath);
  const [posterRule] = core.antigravityPosterGrant(posterPath);

  for (const r of [ghRule, gitRule, posterRule]) {
    // Go RE2 rejects \uXXXX escapes and lookahead/lookbehind.
    assert.equal(/\\u[0-9a-fA-F]{4}|\(\?[=!<]/.test(r), false, r);
  }

  const ghRe = new RegExp(ghRule.slice('command(regex:'.length, -1));
  const gitRe = new RegExp(gitRule.slice('command(regex:'.length, -1));
  const posterRe = new RegExp(posterRule.slice('command(regex:'.length, -1));

  const ghPrefix = 'gh app-auth exec --repo github.com/some-owner/repo "--" gh ';
  const gitPrefix = `git -c "include.path=${gitconfigPath}" push `;
  const posterPrefix = `node ${posterPath} `;

  // Accepted: parentheses inside matching ASCII double or single quotes (with the other quote kind
  // allowed inside), quoted Windows paths, and prior no-parenthesis titles.
  const okArgs = [
    'pr create --base main --head branch --title "feat(GRIM-585): show live now line" --body-file "C:\\Users\\alice\\pr-body.md"',
    "pr create --title 'fix(PACT-372): handle quoted parens'",
    'pr create --title "fix(X): don\'t prompt"',
    'pr create --title "it\'s (ok)"',
    "pr create --title 'say \"hi (ok)\"'",
    'pr create --title "fix: don\'t prompt"',
    'pr create --title "it\u2019s fine"',
    'pr create --title "say \\"hi\\""',
    'pr create --title ""',
    'issue view 1 --json title',
    'origin "refs/heads/feat(1)"',
    'pr create --body-file "\\\\server\\share\\body(1).md"',
  ];
  for (const a of okArgs) {
    assert.equal(ghRe.test(ghPrefix + a), true, `gh ok: ${a}`);
    assert.equal(gitRe.test(gitPrefix + a), true, `git ok: ${a}`);
    assert.equal(posterRe.test(posterPrefix + a), true, `poster ok: ${a}`);
  }

  // Rejected: unquoted parens, forbidden chars (inside quotes too), escaped quotes with parens,
  // unclosed quotes with parens, and PowerShell curly quotes (U+2018-U+201B, U+201C-U+201F).
  const badArgs = [
    'x (command)',
    'pr create --title "ok" (evil)',
    'pr create (evil) --title "ok"',
    'pr create --title "a"(b)',
    'pr create --title (b)"a"',
    'pr create --title "a(b);c"',
    'pr create --title "a(b)&c"',
    'pr create --title "a(b)|c"',
    'pr create --title "a(b)`c"',
    'pr create --title "a(b)$c"',
    'pr create --title "a(b)<c"',
    'pr create --title "a(b)>c"',
    'pr create --title "a(b)\nc"',
    'pr create --title "a(b)\rc"',
    'pr create --title "a\\" (b)"',
    'pr create --title "a" (b)',
    'pr create --title "foo\\"(bar)"',
    'pr create --title \\"foo(bar)\\"',
    'pr create --title "foo\\\\"(bar)',
    'pr create --title "feat(GRIM-585): oops',
    "pr create --title 'feat(GRIM-585): oops",
    'pr create --title "a\' (b)',
    "pr create --title 'it\"s' (b)",
    'pr create --title \u201Cfoo(bar)\u201D',
    'pr create --title \u2018foo(bar)\u2019',
    'pr create --title \u201Efoo(bar)\u201F',
    'pr create --title \u201Afoo(bar)\u201B',
    'pr create --title "a\u201D (b)"',
    "pr create --title 'a\u2019 (b)'",
  ];
  for (const a of badArgs) {
    assert.equal(ghRe.test(ghPrefix + a), false, `gh bad: ${JSON.stringify(a)}`);
    assert.equal(gitRe.test(gitPrefix + a), false, `git bad: ${JSON.stringify(a)}`);
    assert.equal(posterRe.test(posterPrefix + a), false, `poster bad: ${JSON.stringify(a)}`);
  }

  // Old PACT-370 rules are replaced with the new rules in both files, leaving no copy of the old ones.
  const oldGhCli = 'command(regex:^gh app-auth exec --repo github\\.com/some-owner/[A-Za-z0-9._-]+ (?:--|"--") gh [^;&|`$()<>\\r\\n]+$)';
  const oldGitCli = 'command(regex:^git -c "include\\.path=C:/Users/alice/\\.pact/gh-app-antigravity\\.gitconfig" (?:fetch|pull|push)(?: [^;&|`$()<>\\r\\n]+)?$)';
  const oldPosterCli = 'command(regex:^node C:/Users/alice/\\.pact/tools/poster\\.mjs [^;&|`$()<>\\r\\n]+$)';
  const oldGhLeg = 'command(unsandboxed(regex:^gh app-auth exec --repo github\\.com/some-owner/[A-Za-z0-9._-]+ (?:--|"--") gh [^;&|`$()<>\\r\\n]+$))';
  const oldGitLeg = 'command(unsandboxed(regex:^git -c "include\\.path=C:/Users/alice/\\.pact/gh-app-antigravity\\.gitconfig" (?:fetch|pull|push)(?: [^;&|`$()<>\\r\\n]+)?$))';
  const oldPosterLeg = 'command(unsandboxed(regex:^node C:/Users/alice/\\.pact/tools/poster\\.mjs [^;&|`$()<>\\r\\n]+$))';

  const cliBefore = JSON.stringify({ permissions: { allow: [oldGhCli, oldGitCli, oldPosterCli] } });
  const cli1 = core.antigravitySettingsAllowNext(cliBefore, [ghRule, gitRule], core.isIdentityGrant);
  assert.equal(cli1?.changed, true);
  const cli2 = core.antigravitySettingsAllowNext(cli1.text, [posterRule], core.isPosterGrant);
  assert.equal(cli2?.changed, true);
  assert.deepEqual(JSON.parse(cli2.text).permissions.allow, [ghRule, gitRule, posterRule]);

  const cfgBefore = JSON.stringify({ userSettings: { globalPermissionGrants: { allow: [oldGhLeg, oldGitLeg, oldPosterLeg] } } });
  const cfg1 = core.antigravityGrantsNext(cfgBefore, [ghRule, gitRule], core.isIdentityGrant);
  assert.equal(cfg1?.changed, true);
  const cfg2 = core.antigravityGrantsNext(cfg1.text, [posterRule], core.isPosterGrant);
  assert.equal(cfg2?.changed, true);
  assert.deepEqual(JSON.parse(cfg2.text).userSettings.globalPermissionGrants.allow, [ghRule, gitRule, posterRule]);

  // Removing removes the new rules from both files.
  const cliRm1 = core.antigravitySettingsAllowNext(cli2.text, [], core.isIdentityGrant);
  const cliRm2 = core.antigravitySettingsAllowNext(cliRm1.text, [], core.isPosterGrant);
  assert.deepEqual(JSON.parse(cliRm2.text), {});
  const cfgRm1 = core.antigravityGrantsNext(cfg2.text, [], core.isIdentityGrant);
  const cfgRm2 = core.antigravityGrantsNext(cfgRm1.text, [], core.isPosterGrant);
  assert.deepEqual(JSON.parse(cfgRm2.text).userSettings.globalPermissionGrants.allow, []);
});

// PACT-390: the poster's allow rule takes its path in straight quotes too, and nothing else.
test('PACT-390: the poster rule takes the quoted path, only of the same tool in the same folder, alone, and is replaced and removed as the pact\'s own', () => {
  const plain = 'C:/Users/alice/.pact/tools/poster.mjs';
  for (const path of [plain, 'C:/Users/John Smith/.pact/tools/poster.mjs', '/Users/John (b) Smith/.pact/tools/poster.mjs', '/home/zoé/.pact/tools/poster.mjs']) {
    const [current] = core.antigravityPosterGrant(path);
    const others = [path.replace('.pact/', 'other/'), path.replace('tools/', 'tools/sub/'), path.replace('poster.mjs', 'cleaner.mjs'), path.replace('poster.mjs', 'posterxmjs'), `${path}.mjs`, `/x${path}`];
    const args = 'issue-comment --post C:/scratch/p.json';
    const re = new RegExp(current.slice('command(regex:'.length, -1));
    for (const q of ["'", '"']) {
      const good = `node ${q}${path}${q}`;
      assert.equal(re.test(`${good} ${args}`), true, good);
      const bad = [
        ...others.map(p => `node ${q}${p}${q} ${args}`),
        ...[';', '&&', '|', '&', '\n'].map(c => `${good} ${args} ${c} echo hi`),
        `echo hi; ${good} ${args}`,
        `node -e x ${good.slice(5)} ${args}`,
        `node ${q}${path} ${args}`, `node ${path}${q} ${args}`, `node ${q}${path} ${args}${q}`,
        `node ${q}${path}${q === '"' ? "'" : '"'} ${args}`,
        `${good}x ${args}`, `${good}${q}x${q} ${args}`,
        ...['$(echo hi)', '`echo hi`', '$HOME'].flatMap(x => [`node ${q}${path}${x}${q} ${args}`, `node ${q}${x}${path}${q} ${args}`, `${good} ${args} ${q}${x}${q}`]),
        `node \u2018${path}\u2019 ${args}`, `node \u201C${path}\u201D ${args}`,
      ];
      assert.deepEqual(bad.filter(c => re.test(c)), []);
    }
    // Bare only where the rules teach it bare.
    assert.equal(re.test(`node ${path} ${args}`), path === plain, path);
    assert.deepEqual(others.filter(p => re.test(`node ${p} ${args}`)), []);
    const bare = path.replace(/[.()]/g, '\\$&');
    const old = [`command(regex:^node ${bare} [^;&|\`$()<>\\r\\n]+$)`, `command(unsandboxed(regex:^node ${bare} [^;&|\`$()<>\\r\\n]+$))`];
    const cli = core.antigravitySettingsAllowNext(JSON.stringify({ permissions: { allow: [old[0]] } }), [current], core.isPosterGrant);
    assert.deepEqual(JSON.parse(cli.text).permissions.allow, [current]);
    assert.equal(core.antigravitySettingsAllowNext(cli.text, [current], core.isPosterGrant).changed, false);
    assert.deepEqual(JSON.parse(core.antigravitySettingsAllowNext(cli.text, [], core.isPosterGrant).text), {});
    const cfg = core.antigravityGrantsNext(JSON.stringify({ userSettings: { globalPermissionGrants: { allow: [old[1]] } } }), [current], core.isPosterGrant);
    assert.deepEqual(JSON.parse(cfg.text).userSettings.globalPermissionGrants.allow, [current]);
    assert.deepEqual(JSON.parse(core.antigravityGrantsNext(cfg.text, [], core.isPosterGrant).text).userSettings.globalPermissionGrants.allow, []);
  }
});

test('PACT-287 claim 19: the step takes an app with any permission the owner granted', { skip: realGit === null && 'no git on PATH' }, t => {
  const w = world(t, { permissions: { contents: 'write', administration: 'write', workflows: 'write' } });
  assert.equal(w.step(), 0, w.out.join('\n'));
});

test('PACT-287 claim 19: the read as the app runs on the clone\'s own repository when its origin is under the pinned owner; where it fails, the step warns, names the repository and what to do next, and still sets the app up', { skip: realGit === null && 'no git on PATH' }, t => {
  const clone = (t2, origin) => {
    const dir = tempDir(t2, 'pact-id-clone-');
    git(dir, join(dir, 'none.gitconfig'), 'init', '-q');
    git(dir, join(dir, 'none.gitconfig'), 'remote', 'add', 'origin', origin);
    return dir;
  };
  const own = world(t, { clone: clone(t, 'https://github.com/Some-Owner/my-pact.git') });
  assert.equal(own.step(), 0, own.out.join('\n'));
  assert.equal(own.gh('app-auth', 'exec')[0].args[3], 'github.com/Some-Owner/my-pact');
  assert.ok(own.out.some(l => l.endsWith('read GitHub as pact-agent[bot] on Some-Owner/my-pact')), own.out.join('\n'));
  // It tries the entry the step wrote, not setup's.
  assert.match(own.gh('app-auth', 'exec')[0].config, /installation_id: 0\n/);
  const other = world(t, { clone: clone(t, 'https://github.com/someone-else/fork.git'), selection: 'all' });
  assert.equal(other.step(), 0, other.out.join('\n'));
  assert.equal(other.gh('app-auth', 'exec')[0].args[3], 'github.com/Some-Owner/the-pact');
  assert.ok(other.out.some(l => l.endsWith('the app is installed on all repositories there')), other.out.join('\n'));
  assert.equal(core.identityCheckRepo('git@github.com:some-owner/x.git', 'Some-Owner'), 'x');
  assert.equal(core.identityCheckRepo('https://example.org/some-owner/x.git', 'some-owner'), 'the-pact');
  // Where the app works is GitHub's to say, so a failed read is no refusal.
  const missing = world(t, { clone: clone(t, 'https://github.com/Some-Owner/my-pact.git'), installReadFails: true });
  assert.equal(missing.step(), 0, missing.out.join('\n'));
  const at = missing.out.findIndex(l => l.includes('WARN: could not read GitHub as pact-agent[bot] on Some-Owner/my-pact.'));
  assert.ok(at >= 0, missing.out.join('\n'));
  assert.match(missing.out[at + 1], /^NEXT: if there is no such repository, ignore this\. If the app should work on Some-Owner\/my-pact, install it there on GitHub; .*"Roll back to an older version"\.$/);
  assert.equal(existsSync(join(missing.home, '.pact', 'github.json')), true);
});

// PACT-304: GitHub alone decides where the app works, so the config names no account and no installation.
for (const provider of ['claude', 'codex', 'antigravity']) {
  test(`PACT-304: for ${provider} the step writes one entry for all of github.com with no installation, records its bytes, and keeps what setup wrote for going back`, { skip: realGit === null && 'no git on PATH' }, t => {
    const file = home => core.ghAppAuthConfigPath(home, provider);
    const kept = home => join(home, '.pact', 'gh-app-auth', 'setup', `${provider}.yml`); // as the guide's command names it
    const entry = (installation, pattern) => `version: "1"\ngithub_apps:\n  - name: "pact-agent"\n    app_id: ${APP.app_id}\n    installation_id: ${installation}\n    private_key_source: keyring\n    patterns:\n      - "${pattern}"\n`;
    // Setup run again adds its entry beside the install's: the two become one, and the newer setup entry is the one kept.
    let entries: (app: any) => any[] = app => [app];
    const w = world(t, { provider, entries: app => entries(app) });
    for (const [list, installation] of [[entries, 77], [app => [{ ...app, installation_id: 0, patterns: ['github.com/'] }, app, { ...app, installation_id: 88 }], 88], [app => [{ ...app, installation_id: 0, patterns: ['github.com/'] }], 88]] satisfies [(app: any) => any[], number][]) {
      entries = list;
      assert.equal(w.step(), 0, w.out.join('\n'));
      const text = readFileSync(file(w.home), 'utf8');
      assert.equal(text, entry(0, 'github.com/'));
      assert.equal(JSON.parse(readFileSync(join(w.home, ...core.IDENTITY_RECORD_REL.split('/')), 'utf8'))[provider].config, sha(text));
      assert.equal(readFileSync(kept(w.home), 'utf8'), entry(installation, 'github.com/some-owner/'));
    }
  });
}

test('PACT-287 claim 4: a failing read-back leaves the agent gitconfig before it in place, writes no pin and leaves no temp file', t => {
  const w = world(t, { gitFails: true });
  const cfg = join(w.home, '.pact', 'gh-app-claude.gitconfig');
  mkdirSync(dirname(cfg), { recursive: true });
  writeFileSync(cfg, core.IDENTITY_GITCONFIG_PLACEHOLDER);
  refusedWith(w, w.step(), 'identity-readback', /git could not read the helpers back\.$/);
  assert.equal(readFileSync(cfg, 'utf8'), core.IDENTITY_GITCONFIG_PLACEHOLDER);
  assert.equal(existsSync(`${cfg}.pact-tmp`), false);
  assert.equal(existsSync(join(w.home, '.pact', 'github.json')), false);
  assert.equal(existsSync(join(w.home, '.pact', 'identity.json')), false);
  // The read-back ran on the temp file, outside any repository.
  const back = w.calls.find(c => c.git && c.args[0] === 'config');
  assert.equal(slash(String(back?.env.GIT_CONFIG_GLOBAL)), slash(`${cfg}.pact-tmp`));
  assert.equal(slash(String(back?.env.GIT_CEILING_DIRECTORIES)), slash(join(w.home, '.pact')));
});

test('PACT-287: the step refuses a missing config, owner lines below the marker it refuses, and a pin of another owner, each before it writes', t => {
  const none = world(t, { config: false });
  refusedWith(none, none.step(), 'identity-config-missing');

  const tail = world(t);
  mkdirSync(join(tail.home, '.pact'), { recursive: true });
  writeFileSync(join(tail.home, '.pact', 'gh-app-claude.gitconfig'), `[user]\n${core.IDENTITY_OWNER_MARKER}\n[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n`);
  refusedWith(tail, tail.step(), 'identity-gitconfig-tail', /below its marker, url\.$/);
  assert.equal(existsSync(join(tail.home, '.pact', 'github.json')), false);

  const other = world(t);
  mkdirSync(join(other.home, '.pact'), { recursive: true });
  writeFileSync(join(other.home, '.pact', 'github.json'), JSON.stringify({ owner: { login: 'else', id: 5 }, apps: { codex: { ...APP } } }));
  refusedWith(other, other.step(), 'identity-pin-owner');
});

test('PACT-287: the step reads only --home, --provider and --clone, each once', () => {
  const h = WIN ? 'C:\\h' : '/h';
  const c = WIN ? 'C:\\c' : '/c';
  assert.deepEqual(parseStepArgs(['--home', h, '--provider', 'codex']), { home: h, provider: 'codex', clone: null });
  assert.deepEqual(parseStepArgs(['--home', h, '--provider', 'codex', '--clone', c]), { home: h, provider: 'codex', clone: c });
  for (const bad of [[], ['--home', '/h'], ['--home', '/h', '--provider', 'claude', '--x', 'y'], ['--home', '/h', '--home', '/i', '--provider', 'claude']]) assert.equal(parseStepArgs(bad), null, bad.join(' '));
});

// ------------------------------------------------------------ PACT-418: an organization owns the app

const ORG = Object.freeze({ login: 'example-org', id: 501, type: 'Organization' });
const JO = Object.freeze({ login: 'jo', id: 601, type: 'User' });
const pinOf = w => join(w.home, '.pact', 'github.json');
const plantPin = (w, text) => {
  mkdirSync(dirname(pinOf(w)), { recursive: true });
  writeFileSync(pinOf(w), text);
};
const orgPin = (person?) => `${JSON.stringify({ owner: { login: 'example-org', id: 501 }, ...(person ? { person } : {}), apps: { claude: APP } }, null, 2)}\n`;
// Held word for word: this line is all that shows a wrong account at the first apply, and the docs quote it whole.
const PERSON_LINE = "agent identity (claude): the organization example-org owns the app; only jo's comments count as the owner's words. If that isn't you: sign gh in as yourself, move ~/.pact/github.json aside, and apply again.";

// PACT-418 C1
test('PACT-418 claim 1: with an organization\'s app the step pins the organization as owner and the signed-in account as person, and says who counts', { skip: realGit === null && 'no git on PATH' }, t => {
  // GitHub's record holds far more than the login and id: only those two are kept.
  const w = world(t, { appOwner: ORG, user: { ...JO, email: 'jo@example.invalid' } });
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.equal(readFileSync(pinOf(w), 'utf8'), orgPin({ login: 'jo', id: 601 }));
  assert.equal(w.out.filter(l => l === PERSON_LINE).length, 1, w.out.join('\n'));
  // A login a company manages is a person's too.
  const managed = world(t, { appOwner: ORG, user: { ...JO, login: 'jo-b_corp' } });
  assert.equal(managed.step(), 0, managed.out.join('\n'));
  assert.equal(readFileSync(pinOf(managed), 'utf8'), orgPin({ login: 'jo-b_corp', id: 601 }));
});

// The exact bytes the version before the person key wrote: an existing install's file must not change.
const PERSONAL_PIN = '{\n  "owner": {\n    "login": "Some-Owner",\n    "id": 77\n  },\n  "apps": {\n    "claude": {\n      "app_id": 4242,\n      "slug": "pact-agent",\n      "bot_login": "pact-agent[bot]",\n      "bot_id": 9001\n    }\n  }\n}\n';
// PACT-418 C2
test('PACT-418 claim 2: with a personal app the pin is byte for byte what it was, a second apply keeps it, and the signed-in account is never read', { skip: realGit === null && 'no git on PATH' }, t => {
  const w = world(t, { appOwner: { ...OWNER, type: 'User' }, user: JO });
  for (const run of ['first', 'second']) {
    assert.equal(w.step(), 0, w.out.join('\n'));
    assert.equal(readFileSync(pinOf(w), 'utf8'), PERSONAL_PIN, run);
  }
  assert.equal(w.gh('api', 'user').length, 0);
  assert.ok(!w.out.some(l => l.includes('comments count')), w.out.join('\n'));
});

// PACT-418 C6, C9
test('PACT-418 claim 6: another account at a later apply, or no organization, refuses and leaves the pin, the same id with a new login updates it, and an organization\'s pin with no person gains one', { skip: realGit === null && 'no git on PATH' }, t => {
  const w = world(t, { appOwner: ORG, user: JO });
  plantPin(w, orgPin());
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.equal(readFileSync(pinOf(w), 'utf8'), orgPin({ login: 'jo', id: 601 }));
  w.answers.user = { login: 'sam', id: 602, type: 'User' };
  w.out.length = 0;
  refusedWith(w, w.step(), 'identity-pin-person', /pins jo as the person .* signed in as sam\./);
  assert.match(core.nextFor('identity-pin-person'), /the owner's choice, so an agent session stops/);
  assert.equal(readFileSync(pinOf(w), 'utf8'), orgPin({ login: 'jo', id: 601 }));
  // An answer that no longer calls the owner an organization never drops the person without a word.
  const appRead = w.answers[`apps/${APP.slug}`];
  w.answers[`apps/${APP.slug}`] = { ...appRead, owner: { ...ORG, type: 'User' } };
  w.out.length = 0;
  assert.equal(w.step(), 1, w.out.join('\n'));
  const dropped = w.out.findIndex(l => l.startsWith('REFUSED: '));
  assert.match(w.out[dropped], /pins jo .* doesn't say an organization owns/);
  assert.match(w.out[dropped + 1], /^NEXT: .*The owner checks on GitHub who owns the app/);
  assert.equal(readFileSync(pinOf(w), 'utf8'), orgPin({ login: 'jo', id: 601 }));
  w.answers[`apps/${APP.slug}`] = appRead;
  assert.equal(readFileSync(pinOf(w), 'utf8'), orgPin({ login: 'jo', id: 601 }));
  w.answers.user = { ...JO, login: 'jo-renamed' };
  w.out.length = 0;
  assert.equal(w.step(), 0, w.out.join('\n'));
  assert.equal(readFileSync(pinOf(w), 'utf8'), orgPin({ login: 'jo-renamed', id: 601 }));
});

// PACT-418 C7, C9
test('PACT-418 claim 7: a signed-in account GitHub won\'t give, or one that is no person, refuses and writes no pin; an app gh can\'t see gets its own way out', t => {
  const { id, ...noId } = JO;
  const noPerson = [/is not a person's account/, /^NEXT: the owner signs gh in as themselves/] as const;
  for (const [what, user, says, next] of [['the read fails', undefined, /could not read user/, /^NEXT: fix what the line names/], ['an organization', { ...JO, type: 'Organization' }, ...noPerson], ['a bot', { ...JO, type: 'Bot' }, ...noPerson], ['no id', noId, ...noPerson], ['no login', { id, type: 'User' }, ...noPerson], ['a login of no shape GitHub gives', { ...JO, login: 'jo_co' }, ...noPerson]] as const) {
    const w = world(t, { appOwner: ORG, user });
    assert.equal(w.step(), 1, what);
    const refused = w.out.findIndex(l => l.startsWith('REFUSED: '));
    assert.match(w.out[refused], says, what);
    assert.match(w.out[refused + 1], next, what);
    assert.equal(existsSync(pinOf(w)), false, what);
  }
  const hidden = world(t);
  delete hidden.answers[`apps/${APP.slug}`];
  assert.equal(hidden.step(), 1);
  const at = hidden.out.findIndex(l => l.startsWith('REFUSED: '));
  assert.match(hidden.out[at], /could not read apps\/pact-agent/);
  assert.match(hidden.out[at + 1], /^NEXT: the owner checks, .*which account gh is signed in as.*organization's private app.*manager/);
  assert.equal(existsSync(pinOf(hidden)), false);
});
