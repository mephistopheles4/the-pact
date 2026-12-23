// The install's agent-identity step (PACT-287). After an apply with the
// agent-identity switch on, the bootstrap (gates/install.mjs) runs this file
// from the stage, once for each provider the runner named, with the owner's own
// environment, which gh needs to find their login:
//   node gates/install-identity.mjs --home <path> --provider <claude|codex|antigravity>
// It installs gh-app-auth with gh, pinned by tag and by digest; checks that the
// provider's app keeps its key in the keyring, names one pattern for the
// pinned owner, takes no event, and reads its installation, on selected
// repositories or all of them; then writes ~/.pact/github.json and
// the provider's agent gitconfig, and reads the helpers back under the agent
// environment. The pact uses only `exec` and the helper, configured by the
// install. Every decision is a function in install-core.mjs. Each refusal is
// a REFUSED line with its NEXT line; nothing prints a token, a key or a
// file's content.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { depsRequire } from '../pact/deps-load.mjs';
import { literalHomePath } from './harness-render.mjs';
import * as core from './install-core.mjs';
import { writeReplacing } from './install-io.mjs';
// Loaded here, not imported: a commit with no pact/tools must reach seam A, which refuses it, not fail to load.
/** @type {typeof import('../pact/tools/program.mjs') | null} */
const program = await import('../pact/tools/program.mjs').catch(() => null);

const at = (home, rel) => join(home, ...rel.split('/'));

/**
 * gh's data folder, where gh installs an extension: GH_DATA_DIR, else XDG_DATA_HOME's gh, else on Windows
 * LOCALAPPDATA's GitHub CLI, else ~/.local/share/gh.
 * @param {Record<string, string | undefined>} env @param {string} platform @param {string} home
 */
export function ghDataDir(env, platform, home) {
  if (env.GH_DATA_DIR) return env.GH_DATA_DIR;
  if (env.XDG_DATA_HOME) return join(env.XDG_DATA_HOME, 'gh');
  if (platform === 'win32' && env.LOCALAPPDATA) return join(env.LOCALAPPDATA, 'GitHub CLI');
  return join(home, '.local', 'share', 'gh');
}

/** A program from PATH's absolute entries, never the current folder (pact/tools/program.mjs), or null. */
export function findProgram(name, env, platform) {
  if (!program) throw new Error('this commit holds no pact/tools/program.mjs, which finds programs on PATH');
  return program.findProgram(name, { env, platform });
}

/** The owner's environment for gh-app-auth: every GH_APP_* key out, and the provider's config named, but Antigravity's, which is the default. */
export function appEnv(env, home, provider) {
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => !/^GH_APP_/i.test(k)));
  if (provider !== 'antigravity') out.GH_APP_AUTH_CONFIG = core.ghAppAuthConfigPath(home, provider);
  return out;
}

/** Every file under gh-app-auth's data folder but the ones the install expects, each relative to the home folder; a link counts as a file. */
export function strayDataFiles(home) {
  const root = at(home, core.GH_APP_AUTH_DATA_REL);
  if (!existsSync(root)) return [];
  const out = [];
  // fdir walks and enters no link; its listings go through `listed`, which keeps every entry but a folder.
  const listed = (/** @type {string} */ dir, /** @type {{ withFileTypes: true }} */ opts) => {
    const list = readdirSync(dir, opts);
    for (const e of list) {
      const r = relative(root, join(dir, e.name)).split(sep).join('/');
      if (!e.isDirectory() && !(!r.includes('/') && core.GH_APP_AUTH_DATA_KNOWN.includes(e.name) && e.isFile())) out.push(`${core.GH_APP_AUTH_DATA_REL}/${r}`);
    }
    return list;
  };
  const { fdir } = depsRequire('fdir');
  new fdir({ fs: { ...nodeFs, readdirSync: listed } }).withErrors().crawl(root).sync();
  return out.sort();
}

class Stop extends Error {
  /** @param {string} rule @param {string} why @param {string | null} next */
  constructor(rule, why, next = null) {
    super(why);
    this.rule = rule;
    this.why = why;
    this.next = next;
  }
}
/** @param {string} rule @param {string} why @param {string | null} [next] a NEXT line of its own, in place of the rule's @returns {never} */
const stop = (rule, why, next = null) => {
  throw new Stop(rule, why, next);
};

/** A file's temp sibling, written fresh: any one there is removed first, and it is made new, owner-only. */
function writeTemp(file, body) {
  const tmp = `${file}.pact-tmp`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    rmSync(tmp, { force: true });
    writeFileSync(tmp, body, { flag: 'wx', mode: 0o600 });
  } catch {
    rmSync(tmp, { force: true });
    stop('identity-write', `the install could not write ${tmp}.`);
  }
  return tmp;
}
/** The temp file renamed into place. */
function place(tmp, file) {
  try {
    renameSync(tmp, file);
  } catch {
    rmSync(tmp, { force: true });
    stop('identity-write', `the install could not write ${file}.`);
  }
}
/** A whole file written atomically, owner-only, through the install's replacing write. */
const writeWhole = (file, body) => {
  try {
    writeReplacing(file, body, 0o600);
  } catch {
    stop('identity-write', `the install could not write ${file}.`);
  }
};

/** Whether two paths name the same file as written: separators alike, and on Windows, case alike. */
export const samePath = (/** @type {string} */ a, /** @type {string} */ b, /** @type {string} */ platform) => {
  const norm = (/** @type {string} */ p) => (platform === 'win32' ? p.replaceAll('\\', '/').toLowerCase() : p);
  return a !== '' && norm(a) === norm(b);
};

/** @param {string} cmd @param {string[]} args @param {{ env: Record<string, string | undefined>, input?: string, cwd?: string }} opts */
const realRun = (cmd, args, { env, input, cwd }) => spawnSync(cmd, args, { env, cwd, input: input ?? '', encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 1 << 26, shell: false });

/**
 * One provider's step. `run(cmd, args, { env })` runs a program and gives { status, stdout, error }; `find(name)` finds
 * one on PATH; `realpath(path)` resolves a path's links; `out(line)` prints. `clone` is the pact clone the bootstrap runs from, whose origin names the
 * repository the installation read runs against. Returns 0 on a pass, 1 on a refusal (its REFUSED and NEXT lines printed).
 * @param {{ home: string, provider: string, env: Record<string, string | undefined>, clone?: string | null, platform?: string, arch?: string,
 *   run?: typeof realRun, find?: (name: string) => string | null, realpath?: (path: string) => string, out?: (line: string) => void,
 *   digests?: Readonly<Record<string, string | null>> }} opts
 */
export function identityStep({ home, provider, env, clone = null, platform = process.platform, arch = process.arch, run = realRun, find, realpath = realpathSync, out = l => process.stdout.write(`${l}\n`), digests = core.GH_APP_AUTH_DIGESTS }) {
  const say = l => out(`agent identity (${provider}): ${l}`);
  find ??= name => findProgram(name, env, platform);
  try {
    if (!['claude', 'codex', 'antigravity'].includes(provider)) stop('identity-gh', 'the identity step was given a provider it does not know.');
    // The owner's own shell: a gh-app-auth key in it reaches Claude Code's and Antigravity's sessions, so it is named, never its value.
    // A session the install set up carries the gh-app-auth config path the install wrote for its harness; that one is the pact's own.
    const pactConfig = (/** @type {string} */ k) => /^GH_APP_AUTH_CONFIG$/i.test(k) && ['claude', 'codex'].some(p => samePath(env[k] ?? '', core.ghAppAuthConfigPath(home, p), platform));
    for (const k of Object.keys(env).filter(k => /^GH_APP_/i.test(k) && !pactConfig(k)).sort()) out(`WARN: your environment sets ${k}; the sessions this shell starts inherit it. Unset it in your shell's profile.`);
    const gh = find('gh') ?? stop('identity-gh-missing', 'agent-identity needs GitHub CLI (gh), and none was found on PATH.');
    const ghRun = (args, e = env) => run(gh, args, { env: e });
    const ok = (r, rule, why) => (r.error || r.status !== 0 ? stop(rule, why) : r.stdout ?? '');
    const owners = { ...env };

    // gh-app-auth itself: gh's pinned install of the tag, checked against the digest the pact pins (S3.D4).
    const ext = join(ghDataDir(env, platform, home), 'extensions', core.GH_APP_AUTH.name);
    const binary = join(ext, `${core.GH_APP_AUTH.name}${platform === 'win32' ? '.exe' : ''}`);
    const manifest = () => (existsSync(join(ext, 'manifest.yml')) ? core.ghManifest(readFileSync(join(ext, 'manifest.yml'), 'utf8')) : null);
    const install = () => ok(ghRun(['extension', 'install', core.GH_APP_AUTH.repo, '--pin', core.GH_APP_AUTH.tag], owners), 'identity-gh', `gh could not install ${core.GH_APP_AUTH.repo} ${core.GH_APP_AUTH.tag}.`);
    if (!existsSync(ext)) install();
    if (!core.ghManifestPinned(manifest())) {
      ok(ghRun(['extension', 'remove', core.GH_APP_AUTH.command], owners), 'identity-gh', 'gh could not remove the gh-app-auth install that is not the pinned release.');
      install();
      if (!core.ghManifestPinned(manifest())) stop('identity-manifest', `gh does not record a pinned install of ${core.GH_APP_AUTH.repo} ${core.GH_APP_AUTH.tag}.`);
    }
    const asset = core.ghAppAuthAsset(platform, arch);
    const want = asset === null ? null : (digests[asset] ?? null);
    if (want === null) stop('identity-digest-unpinned', `this commit pins no sha256 for gh-app-auth ${core.GH_APP_AUTH.tag} on ${asset ?? `${platform}-${arch}`}.`);
    let have = null;
    try {
      have = createHash('sha256').update(readFileSync(binary)).digest('hex');
    } catch {}
    if (have !== want) {
      const removed = ghRun(['extension', 'remove', core.GH_APP_AUTH.command], owners);
      // The agent gitconfig must not name a helper that runs this binary.
      if (provider !== 'antigravity') writeWhole(core.identityGitconfigPath(home, provider), core.IDENTITY_GITCONFIG_PLACEHOLDER);
      if (removed.error || removed.status !== 0) stop('identity-digest-remove', `the gh-app-auth binary gh installed does not match the sha256 pinned for ${asset}, and gh could not remove it.`);
      stop('identity-digest', `the gh-app-auth binary gh installed does not match the sha256 pinned for ${asset}; it was removed.`);
    }
    say(`gh-app-auth ${core.GH_APP_AUTH.tag}: pinned, sha256 as pinned for ${asset}`);

    // The key, in the keyring only (S3.D5).
    if (platform === 'linux' && !env.DBUS_SESSION_BUS_ADDRESS) stop('identity-keyring-linux', 'this Linux session has no D-Bus session bus, so it has no Secret Service to keep the key in.');
    const cfgRel = core.ghAppAuthConfigRel(provider);
    if (!existsSync(at(home, cfgRel))) stop('identity-config-missing', `${provider}'s gh-app-auth config ~/${cfgRel} is missing.`);
    // Its bytes as the list below reads them, recorded for the guard, which refuses a call once they change.
    const configSha = createHash('sha256').update(readFileSync(at(home, cfgRel))).digest('hex');
    const listed = core.identityListApp(ok(ghRun(['app-auth', 'list', '--format', 'json'], appEnv(env, home, provider)), 'identity-gh', `gh-app-auth could not list ${provider}'s config.`), provider);
    if ('refusal' in listed) return stop(listed.refusal.rule, listed.refusal.why);
    const { app } = listed;
    if (app.source !== 'keyring') stop('identity-key-storage', `${provider}'s app keeps its key somewhere other than the keyring.`);
    const stray = strayDataFiles(home);
    if (stray.length) stop('identity-stray-file', `gh-app-auth's data folder holds a file the install doesn't expect: ~/${stray[0]}${stray.length > 1 ? ` (and ${stray.length - 1} more)` : ''}. Its content is not read.`);

    // The owner and the app, read in public as the owner (S3.D6).
    const owner = core.identityPatternOwner(app.patterns);
    if (owner === null) stop('identity-config-pattern', `${provider}'s gh-app-auth config must hold exactly one pattern, github.com/<owner>/, as the dry run's setup command writes it.`);
    const api = (path, rule) => {
      const text = ok(ghRun(['api', path], owners), 'identity-read', `gh could not read ${path} from GitHub.`);
      try {
        return JSON.parse(text);
      } catch {
        return stop(rule, `GitHub's answer for ${path} is not JSON.`);
      }
    };
    const user = api(`users/${owner}`, 'identity-read');
    if (typeof user?.login !== 'string' || user.login.toLowerCase() !== owner || !Number.isSafeInteger(user.id)) stop('identity-config-pattern', `the pattern's owner is not a GitHub account by that name; rerun setup with the command the dry run printed.`);
    const botLogin = `${app.name}[bot]`;
    const bot = api(`users/${encodeURIComponent(botLogin)}`, 'identity-read');
    if (bot?.login !== botLogin || !Number.isSafeInteger(bot.id) || bot.id <= 0) stop('identity-config', `${provider}'s app is not named by its slug: GitHub has no ${botLogin}.`);
    const problem = core.identityAppProblem(api(`apps/${app.name}`, 'identity-read'), { appId: app.app_id, ownerId: user.id });
    if (problem) stop(problem.rule, problem.why);

    // Its installation, read as the app through exec, with gh finding no login of its own (S3.D6).
    const asApp = { ...appEnv(env, home, provider), GH_CONFIG_DIR: core.ghConfigDir(home), GH_TOKEN: '', GITHUB_TOKEN: '', GH_ENTERPRISE_TOKEN: '', GITHUB_ENTERPRISE_TOKEN: '' };
    const gitForOrigin = clone === null ? null : find('git');
    const originRead = gitForOrigin === null ? null : run(gitForOrigin, ['-C', clone, 'config', '--get', 'remote.origin.url'], { env: owners });
    const repo = `${owner}/${core.identityCheckRepo(originRead && !originRead.error && originRead.status === 0 ? originRead.stdout ?? '' : null, owner)}`;
    const instRead = ghRun(['app-auth', 'exec', '--repo', `github.com/${repo}`, '--', 'gh', 'api', 'installation/repositories?per_page=1'], asApp);
    if (instRead.error || instRead.status !== 0) stop('identity-install-read', `the installation read as ${botLogin} on ${repo} failed.`, `NEXT: the owner installs the app on ${repo}, then runs the install again; the app must be installed there.`);
    const inst = instRead.stdout ?? '';
    let instDoc = null;
    try {
      instDoc = JSON.parse(inst);
    } catch {}
    const instProblem = core.identityInstallProblem(instDoc);
    if (instProblem) stop(instProblem.rule, instProblem.why);
    say(`${botLogin} (app ${app.app_id}): key in the keyring, no events, installed on ${instDoc.repository_selection} repositories`);

    // The pin record and the agent gitconfig, each written whole, then the read-back (S3.D3, S3.D6).
    const pinFile = at(home, '.pact/github.json');
    const pinned = { app_id: app.app_id, slug: app.name, bot_login: botLogin, bot_id: bot.id };
    const pin = core.identityPinNext(existsSync(pinFile) ? readFileSync(pinFile, 'utf8') : null, { login: user.login, id: user.id }, provider, pinned);
    if ('refusal' in pin) stop(pin.refusal.rule, pin.refusal.why);
    const cfgFile = core.identityGitconfigPath(home, provider);
    let mine = '';
    if (existsSync(cfgFile)) {
      if (lstatSync(cfgFile).isSymbolicLink() || !lstatSync(cfgFile).isFile()) stop('identity-gitconfig', `the agent gitconfig for ${provider} is not a plain file.`);
      const split = core.identityGitconfigSplit(readFileSync(cfgFile, 'utf8'));
      mine = split.owner;
      const refused = core.identityOwnerLinesRefused(mine);
      if (refused.length) stop('identity-gitconfig-tail', `the agent gitconfig for ${provider} holds, below its marker, ${refused.join(', ')}.`);
    }
    const text = core.identityGitconfigText({ userHome: home, binary, app: pinned, xdg: existsSync(at(home, '.config/git/config')) }) + mine;
    // The gitconfig is read back from its temp file, outside any repository, and goes into place only if it passes;
    // a failing read-back leaves the file before it as it was. The pin follows.
    const tmp = writeTemp(cfgFile, text);
    const git = find('git');
    const pactDir = at(home, '.pact');
    const gitEnv = { ...Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_(?:CONFIG|DIR$|WORK_TREE$|CEILING_DIRECTORIES$)/i.test(k))), GIT_CEILING_DIRECTORIES: pactDir };
    const readArgs = ['config', '-z', '--get-regexp', '^credential\\..*helper$'];
    const back = git === null ? null : provider === 'antigravity' ? run(git, ['-c', `include.path=${tmp.replaceAll('\\', '/')}`, ...readArgs], { env: gitEnv, cwd: pactDir }) : run(git, readArgs, { env: { ...gitEnv, GIT_CONFIG_GLOBAL: tmp }, cwd: pactDir });
    const verdict = back === null ? 'no git was found on PATH to read the helpers back' : back.error || back.status !== 0 ? 'git could not read the helpers back' : core.identityReadBack(back.stdout ?? '', core.identityHelper(binary));
    if (verdict !== null) {
      rmSync(tmp, { force: true });
      stop('identity-readback', `under the agent environment, ${verdict}.`);
    }
    place(tmp, cfgFile);
    writeWhole(pinFile, pin.text);
    const recordFile = at(home, core.IDENTITY_RECORD_REL);
    const gitconfigSha = createHash('sha256').update(core.identityGitconfigSplit(text).pact).digest('hex');
    // The poster runs gh and gh-app-auth by these paths, never by name, and only as regular files: gh is recorded as
    // the file its links lead to (PACT-287 S3.D9).
    writeWhole(recordFile, core.identityRecordNext(existsSync(recordFile) ? readFileSync(recordFile, 'utf8') : null, provider, { gitconfig: gitconfigSha, config: configSha }, { gh: realpath(gh), 'gh-app-auth': binary }));
    say(`wrote ~/.pact/github.json, ~/${core.IDENTITY_RECORD_REL} and ~/.pact/gh-app-${provider}.gitconfig; git runs gh-app-auth's helper alone for https://github.com`);
    // Each harness runs the app's forms outside its own sandbox, with no prompt (PACT-287 decision 253).
    if (provider === 'codex') {
      writeWhole(at(home, core.CODEX_IDENTITY_RULES_REL), core.codexIdentityRulesText());
      say(`wrote ~/${core.CODEX_IDENTITY_RULES_REL}; Codex runs the app's gh form and git's push, fetch and pull outside its sandbox, and every Codex rule on git or gh, yours included, matches the plain name only`);
    }
    if (provider === 'antigravity') {
      const agFile = at(home, core.ANTIGRAVITY_CONFIG_REL);
      const there = existsSync(agFile);
      if (there && (lstatSync(agFile).isSymbolicLink() || !lstatSync(agFile).isFile())) stop('identity-antigravity-config', `Antigravity's config ~/${core.ANTIGRAVITY_CONFIG_REL} is not a plain file.`);
      const literal = literalHomePath(home, '.pact/gh-app-antigravity.gitconfig', platform);
      // config.json keeps the legacy unsandboxed(regex:^...$) form until command(regex:^...$) there is live-proved.
      const legacyWanted = core.antigravityIdentityGrants(owner, literal.isLiteral ? literal.text : null, { legacy: true });
      const cliWanted = core.antigravityIdentityGrants(owner, literal.isLiteral ? literal.text : null);
      const next = core.antigravityGrantsNext(there ? readFileSync(agFile, 'utf8') : '{}\n', legacyWanted);
      if (next === null) stop('identity-antigravity-config', `Antigravity's config ~/${core.ANTIGRAVITY_CONFIG_REL} is not a JSON object the install reads.`);
      if (next.changed) writeWhole(agFile, next.text);
      const retired = next.removed.filter((/** @type {unknown} */ g) => typeof g === 'string' && /gh-app\\?\.mjs/.test(g));
      const gone = retired.length ? `; removed ${retired.length} grant(s) for the retired gh-app.mjs` : '';
      // PACT-370: agy acp reads permissions.allow in ~/.gemini/antigravity-cli/settings.json.
      // Only write there when ~/.gemini/antigravity-cli already exists (matching install-run.mjs).
      // Invalid JSON, a dangling symlink, or a non-file target leaves it untouched with a warning.
      const agCliFile = at(home, core.AG_CLI_SETTINGS);
      let cliNote = '';
      if (existsSync(dirname(agCliFile))) {
        let cliExists = false;
        let cliPlain = true;
        try {
          lstatSync(agCliFile);
          cliExists = true;
        } catch (e) {
          if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'ENOENT') cliPlain = false;
        }
        if (cliExists && cliPlain) {
          try {
            cliPlain = statSync(agCliFile).isFile();
          } catch {
            cliPlain = false;
          }
        }
        if (!cliPlain) {
          say(`WARN: ~/${core.AG_CLI_SETTINGS} is not a regular file; leaving it untouched.`);
        } else {
          const cliText = cliExists ? readFileSync(agCliFile, 'utf8') : '{}\n';
          const cliNext = core.antigravitySettingsAllowNext(cliText, cliWanted, core.isIdentityGrant);
          if (cliNext === null) say(`WARN: ~/${core.AG_CLI_SETTINGS} is not a valid JSON object; leaving it untouched.`);
          else {
            if (cliNext.changed) writeReplacing(agCliFile, Buffer.from(cliNext.text, 'utf8'));
            cliNote = ` and ~/${core.AG_CLI_SETTINGS}`;
          }
        }
      }
      say(`Antigravity's grants in ~/${core.ANTIGRAVITY_CONFIG_REL}${cliNote}: its gh${literal.isLiteral ? ' and git forms run' : ' form runs'} outside its sandbox${gone}; Antigravity reads its grants when a session starts, so restart open Antigravity sessions`);
    }
    return 0;
  } catch (e) {
    if (!(e instanceof Stop)) {
      out(`REFUSED: the identity step for ${provider} failed while it ran.`);
      out(core.FAILED_NEXT);
      return 1;
    }
    out(`REFUSED: agent identity (${provider}): ${e.why}`);
    out(e.next ?? /** @type {string} */ (core.nextFor(e.rule) ?? core.FAILED_NEXT));
    return 1;
  }
}

/** The command line: --home and --provider, each once, and --clone at most once; nothing else. */
export function parseStepArgs(argv) {
  /** @type {Record<string, string | null>} */
  const opts = { home: null, provider: null, clone: null };
  for (let i = 0; i < argv.length; i += 2) {
    const k = { '--home': 'home', '--provider': 'provider', '--clone': 'clone' }[argv[i]] ?? null;
    if (k === null || opts[k] !== null || argv[i + 1] === undefined) return null;
    opts[k] = argv[i + 1];
  }
  return opts.home && opts.provider ? { home: resolve(opts.home), provider: opts.provider, clone: opts.clone === null ? null : resolve(opts.clone) } : null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseStepArgs(process.argv.slice(2));
  if (opts === null) {
    process.stdout.write('REFUSED: the identity step takes --home <path> --provider <name> [--clone <path>].\nNEXT: run node gates/install.mjs from the root of the clone; it starts the step itself.\n');
    process.exitCode = 1;
  } else process.exitCode = identityStep({ ...opts, env: process.env });
}
