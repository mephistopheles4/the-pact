// What the agent-identity step decides, which gates/install-identity.mts runs:
// the providers, the gh environment, the pin, the gitconfig and the record.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { GH_ENV_PROVIDERS, IDENTITY_ENV_KNOWN, IDENTITY_ENV_RETIRED, refuse } from './install-core.mts';
import { isMap } from './install-json.mts';

// ------------------------------------------------------------ the agent-identity switch (#603, PACT-287)

// Agent sessions get their GitHub App identity from the gh extension gh-app-auth, which the apply installs and
// checks (gates/install-identity.mts). The pact uses only `exec` and the helper, configured by the install: the
// agent gitconfig names the helper, and each harness's environment names its provider's config.

/** The gh extension the switch installs: its repository, the name gh runs it by, and the release the pact pins. */
export const GH_APP_AUTH = Object.freeze({ repo: 'AmadeusITGroup/gh-app-auth', owner: 'AmadeusITGroup', name: 'gh-app-auth', command: 'app-auth', tag: 'v0.2.0' });
/**
 * The sha256 of each release asset of GH_APP_AUTH.tag, by `<os>-<arch>` (the Windows assets end in .exe), from the
 * release's per-asset digests. Whoever bumps the tag fills this from the new release's digests and an attestation
 * check of each asset, in the same change. An asset with no digest here is
 * refused, never run.
 */
export const GH_APP_AUTH_DIGESTS: Readonly<Record<string, string | null>> = Object.freeze({
  'darwin-amd64': 'ebbb5b88fd0f64030071205a67a18a7b83714ebb68ef4d04d1b287a935fc1d7c',
  'darwin-arm64': '15cf674ce007400cdf141bc74591f3e6271843fed4a088509c3cf0119a746b61',
  'linux-amd64': '03b1c05f581bc00208f419256cb803bad4e1581e0a03398e46b89f1670917141',
  'linux-arm64': '742414dc9f6236265edbff817731af4b50f99b95e7bda29b1d6da911eac641c3',
  'windows-amd64': '194c38d53d9e2fbcf0bf6e8d2d7e192efe7a82220cc77e827f2d132e7f3c770a',
  'windows-arm64': 'bc6ff1ce0136516f8ada6c97087455c3cb981157e373b20504369e3d40e2e912',
});
/** The release asset for a Node platform and arch, as GH_APP_AUTH_DIGESTS names it, or null for one the pact doesn't pin. */
export function ghAppAuthAsset(platform, arch) {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[platform];
  const cpu = { x64: 'amd64', arm64: 'arm64' }[arch];
  return os && cpu ? `${os}-${cpu}` : null;
}
/** gh-app-auth's own data folder under the home folder, the same on every OS; its default config sits in it. */
export const GH_APP_AUTH_DATA_REL = '.config/gh/extensions/gh-app-auth';
/** The files the install expects in that folder: the default config, Antigravity's. Anything else there is refused. */
export const GH_APP_AUTH_DATA_KNOWN = Object.freeze(['config.yml']);
/** The repository the installation read runs against when the pact clone's origin is not under the pinned owner. */
export const IDENTITY_CHECK_REPO = 'the-pact';
/**
 * The repository the installation read runs against: the name of the pact clone's own origin, a github.com
 * address, when its owner is `owner` as GitHub compares logins, else IDENTITY_CHECK_REPO.
 */
export function identityCheckRepo(origin: string | null, owner: string) {
  const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec((origin ?? '').trim());
  return m && m[1].toLowerCase() === owner.toLowerCase() && m[2] !== '.' && m[2] !== '..' ? m[2] : IDENTITY_CHECK_REPO;
}
/**
 * A recorded settings entry for a retired identity key that the live settings no longer hold at all. The apply removes
 * such a key, so its absence is the state the apply makes, not drift; a value changed in place still is.
 */
export function retiredEntryGone(entry, live) {
  const [top, name = ''] = String(entry.key).split('.');
  if (top !== 'env' || !IDENTITY_ENV_RETIRED.includes(name)) return false;
  const env = isMap(live.get('env')) ? live.get('env') : new Map();
  return !env.has(name);
}
/** Every gh-app-auth key a harness environment must not carry: any `GH_APP_*` key but the config's. Names only. */
export const strayAppKeys = (keys: Iterable<string>) => [...keys].filter(k => /^GH_APP_/i.test(k) && k !== 'GH_APP_AUTH_CONFIG').sort();
const slashed = p => String(p).replaceAll('\\', '/');
const homeOf = home => slashed(home).replace(/\/$/, '');
/** The agent gitconfig for a provider's app, written by the apply, in the neutral home under the home folder. */
export const identityGitconfigPath = (home, provider = 'claude') => `${homeOf(home)}/.pact/gh-app-${provider}.gitconfig`;
/** The gh config folder GH_CONFIG_DIR names, holding the placeholder login. */
export const ghConfigDir = home => `${homeOf(home)}/.pact/gh-config`;
/** A provider's gh-app-auth config: its own file for Claude Code and Codex, gh-app-auth's default for Antigravity, which has no env setting. */
export const ghAppAuthConfigPath = (home, provider = 'claude') => (provider === 'antigravity' ? `${homeOf(home)}/${GH_APP_AUTH_DATA_REL}/config.yml` : `${homeOf(home)}/.pact/gh-app-auth/${provider}.yml`);
/** The same, relative to the home folder. */
export const ghAppAuthConfigRel = (provider = 'claude') => (provider === 'antigravity' ? `${GH_APP_AUTH_DATA_REL}/config.yml` : `.pact/gh-app-auth/${provider}.yml`);
/**
 * The value the install gives each switch-owned key for a provider, a Map in key order (PACT-287 S3.D7): the agent
 * gitconfig, no prompts, no askpass program (an empty GIT_ASKPASS also skips core.askPass and SSH_ASKPASS), none
 * of the git settings another program put in the environment (git reads an empty GIT_CONFIG_COUNT as 0, PACT-507), the
 * placeholder gh config folder, the four token keys empty, and the provider's config.
 */
export const identityEnvWanted = (home: string, provider: string = 'claude') => new Map([
  ['GIT_CONFIG_GLOBAL', identityGitconfigPath(home, provider)],
  ['GIT_TERMINAL_PROMPT', '0'],
  ['GCM_INTERACTIVE', 'never'],
  ['GIT_ASKPASS', ''],
  ['GIT_CONFIG_COUNT', ''],
  ['GIT_CONFIG_PARAMETERS', ''],
  ['GH_CONFIG_DIR', ghConfigDir(home)],
  ['GH_TOKEN', ''],
  ['GITHUB_TOKEN', ''],
  ['GH_ENTERPRISE_TOKEN', ''],
  ['GITHUB_ENTERPRISE_TOKEN', ''],
  ['GH_APP_AUTH_CONFIG', ghAppAuthConfigPath(home, provider)],
]);

/**
 * The switch's env plan: `set` (key to value, only where the live value differs),
 * `drop` (keys), `record` (what the record holds next) and `conflicts` (keys the
 * owner's own env already sets). On, a key is the install's own only when the
 * record lists it with the live value; any other live value, or a live key that
 * differs from it only in letter case, is the owner's and a conflict, and the
 * install never overwrites it. A recorded key no longer wanted, a retired one
 * included, and off every recorded key, is dropped only while its live value is
 * still the recorded one.
 */
export function identityEnvPlan(live, on, recorded, wanted) {
  const env = isMap(live.get('env')) ? live.get('env') : new Map();
  const ours = k => Object.hasOwn(recorded, k) && env.get(k) === recorded[k];
  const leaving = IDENTITY_ENV_KNOWN.filter(k => (!on || !wanted.has(k)) && env.has(k) && ours(k));
  if (!on) return { set: new Map(), drop: leaving, record: {}, conflicts: [] };
  const set = new Map();
  const record = {};
  const conflicts = [];
  for (const [k, v] of wanted) {
    const twin = [...env.keys()].some(x => x !== k && x.toLowerCase() === k.toLowerCase());
    if (twin || (env.has(k) && !ours(k))) {
      conflicts.push(k);
      continue;
    }
    record[k] = v;
    if (env.get(k) !== v) set.set(k, v);
  }
  return { set, drop: leaving, record, conflicts };
}

/**
 * The providers whose agent identity the install sets up (PACT-287 S3.D2), with the switch on: each of
 * GH_ENV_PROVIDERS that is taken, Claude Code only with CLAUDE_CODE_REMOTE unset (`remote`), and Codex and
 * Antigravity only once their gh-app-auth config exists (`configured`). Claude Code's config is required: `missing`
 * names it when it isn't there. `lines` are the dry run's, one for each taken provider left out.
 */
export function identityProviders({ identityOn, taken, remote, configured }: { identityOn: boolean, taken: string[], remote: string | undefined, configured: string[] }): { providers: string[], missing: string[], lines: { provider: string, line: string }[] } {
  if (!identityOn) return { providers: [], missing: [], lines: [] };
  const providers = [];
  const missing = [];
  const lines = [];
  for (const p of GH_ENV_PROVIDERS.filter(p => taken.includes(p))) {
    if (p === 'claude' && remote !== undefined) lines.push({ provider: p, line: 'agent identity: not set up for claude (Claude Code cloud, CLAUDE_CODE_REMOTE is set)' });
    else if (configured.includes(p)) providers.push(p);
    else if (p === 'claude') missing.push(p);
    else lines.push({ provider: p, line: `agent identity: not set up for ${p} (no gh-app-auth config at ~/${ghAppAuthConfigRel(p)}; the setup command below makes one)` });
  }
  return { providers, missing, lines };
}

/**
 * The owner's setup command for a provider's app (PACT-287 S4), POSIX and PowerShell, with the pattern filled in
 * from the pinned owner, or `<owner>` when none is pinned yet. Antigravity's has no variable.
 */
export function identitySetupLines(provider: string, owner: string | null) {
  const args = `gh app-auth setup --app-id <app id> --key-file <key file> --patterns github.com/${owner === null ? '<owner>' : owner.toLowerCase()}/ --name <app slug>`;
  if (provider === 'antigravity') return [`  setup for antigravity: ${args}`];
  return [
    `  setup for ${provider} (POSIX): GH_APP_AUTH_CONFIG=~/${ghAppAuthConfigRel(provider)} ${args}`,
    `  setup for ${provider} (PowerShell): $env:GH_APP_AUTH_CONFIG = "$HOME/${ghAppAuthConfigRel(provider)}"; ${args}; Remove-Item Env:GH_APP_AUTH_CONFIG`,
  ];
}

// ------------------------------------------------------------ the gh environment (PACT-186 S2.5)

/** gh's config with the placeholder login; the guard holds the same (a test keeps them equal). */
export const GH_PLACEHOLDER_HOSTS = 'github.com:\n    user: pact-no-login\n    oauth_token: pact-no-login\n    git_protocol: https\n';
/** The gh environment's files: the stage path each is made at, and its home path. */
export const GH_ENV_FILES: readonly (readonly [string, string])[] = Object.freeze([Object.freeze(['gh-env/hosts.yml', '.pact/gh-config/hosts.yml'] as const)]);
/** Each gh environment file's text, keyed by its home path. */
export const ghEnvTexts = () => new Map([['.pact/gh-config/hosts.yml', GH_PLACEHOLDER_HOSTS]]);
/** The folders the gh environment's files sit in, and an older install's shim folder: each goes once empty, while the environment is off or gone. */
// Old identity files the upgrade removes (PACT-287 S3.D12).
export const GH_ENV_FOLDERS = Object.freeze(['.pact/gh-config', '.pact/gh-shim']);
/** The files gh writes into its config folder on its own: none, per T0's measure. */
export const GH_CONFIG_KNOWN = Object.freeze([]);
/**
 * The runner's line, right before its pass, that asks the bootstrap to run the identity step once for each provider
 * it names, in order (PACT-287); install.mjs reads it with the same pattern.
 */
export const identityStepMark = (providers: string[]) => `IDENTITY: ${providers.join(',')}`;
export const IDENTITY_STEP_RE = /^IDENTITY: ((?:claude|codex|antigravity)(?:,(?:claude|codex|antigravity))*)$/;
/** The identity keys whose values hold the owner's home: the dry run names them, never prints them (#603, PACT-186, PACT-260). */
export const IDENTITY_ENV_HIDDEN = Object.freeze({ GIT_CONFIG_GLOBAL: 'the agent gitconfig', GH_CONFIG_DIR: "the pact's gh config folder", GH_APP_AUTH_CONFIG: "the provider's gh-app-auth config" });

/**
 * What an older install's identity left that this one removes or names (PACT-287 S3.D12): files gh-app.mjs wrote in
 * the neutral home, and the key folder it kept on Linux, which only the owner deletes.
 */
// Old identity files the upgrade removes (PACT-287 S3.D12).
export const IDENTITY_OLD_FILES = Object.freeze(['.pact/gh-path.json', '.pact/gh-app-calls.json']);
export const IDENTITY_OLD_KEY_FOLDER = '.local/share/the-pact-gh-app';
/** Whether a gitconfig's text names the old helper, gh-app.mjs. */
export const oldHelperIn = (text: string) => /^\s*helper\s*=.*gh-app\.mjs/im.test(text);
/** The owner's steps to remove the old gh-app keys from every store, headed by when to take them. */
export const IDENTITY_OLD_KEY_STEPS = Object.freeze([
  'NOTE: the old gh-app keys stay in your key stores; remove them only after an agent push and a PR have worked as the app in every harness, and on your own sign-off (docs/agent-identity.md):',
  '  Windows: Credential Manager, Windows Credentials, Generic Credentials: each item named the-pact/gh-app/<provider>/...',
  '  macOS: security delete-generic-password -a the-pact -s the-pact/gh-app/<provider>/key, and the same for each the-pact/gh-app/... item Keychain Access lists',
  '  Linux with a Secret Service: secret-tool clear pact-store the-pact',
  `  the key folder, where it exists: delete ~/${IDENTITY_OLD_KEY_FOLDER}/`,
  "  then delete each app's old private key on its GitHub page.",
]);
/** The owner's steps once the switch is off: the install leaves gh-app-auth, its configs and its keyring items. */
export const IDENTITY_OFF_STEPS = Object.freeze([
  'NOTE: agent-identity is off; gh-app-auth, its configs and its keyring items stay. To remove them yourself:',
  '  for each config: GH_APP_AUTH_CONFIG=<config> gh app-auth remove --app-id <app id> (Antigravity: the same without the variable)',
  '  then: gh extension remove app-auth',
]);

// ------------------------------------------------------------ the pin, the gitconfig and the record

const PIN_PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
const PIN_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
/** A login a company manages, as GitHub's docs give it: a name, an underscore and the enterprise's 3 to 8 letter-or-digit short code, 39 characters in all. Only the pin's `person` may be one. */
const PIN_MANAGED_LOGIN_RE = /^(?=.{1,39}$)[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*_[A-Za-z0-9]{3,8}$/;
const isPersonLogin = login => typeof login === 'string' && (PIN_LOGIN_RE.test(login) || PIN_MANAGED_LOGIN_RE.test(login));
const PIN_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;

/**
 * The pin record's text read whole (`~/.pact/github.json`): `{ owner: { login, id }, apps }`, with `person`, in the
 * owner's shape, where an organization owns the apps; or null when it is not the pin's exact shape. `owner` is the
 * account that owns the apps, and `person`, else `owner`, is whose words count. Nothing is looked up.
 */
export function identityPin(text): { owner: { login: string, id: number }, person?: { login: string, id: number }, apps: Record<string, { app_id: number, slug: string, bot_login: string, bot_id: number }> } | null {
  let pin;
  try {
    pin = JSON.parse(text);
  } catch {
    return null;
  }
  const keys = (o, want) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === want.length && want.every(k => Object.hasOwn(o, k));
  const isId = n => Number.isSafeInteger(n) && n > 0;
  const isAccount = a => keys(a, ['login', 'id']) && typeof a.login === 'string' && PIN_LOGIN_RE.test(a.login) && isId(a.id);
  const isPerson = a => keys(a, ['login', 'id']) && isPersonLogin(a.login) && isId(a.id);
  const named = keys(pin, ['owner', 'person', 'apps']);
  if (!(named || keys(pin, ['owner', 'apps'])) || !isAccount(pin.owner) || (named && !isPerson(pin.person))) return null;
  if (pin.apps === null || typeof pin.apps !== 'object' || Array.isArray(pin.apps)) return null;
  for (const [p, v] of Object.entries<any>(pin.apps)) {
    if (!PIN_PROVIDERS.includes(p) || !keys(v, ['app_id', 'slug', 'bot_login', 'bot_id']) || !isId(v.app_id) || !isId(v.bot_id) || typeof v.slug !== 'string' || !PIN_SLUG_RE.test(v.slug) || v.bot_login !== `${v.slug}[bot]`) return null;
  }
  return { owner: { login: pin.owner.login, id: pin.owner.id }, ...(named ? { person: { login: pin.person.login, id: pin.person.id } } : {}), apps: Object.fromEntries(Object.entries<any>(pin.apps).map(([p, a]) => [p, { app_id: a.app_id, slug: a.slug, bot_login: a.bot_login, bot_id: a.bot_id }])) };
}

/** The person an organization's app is pinned with, from GitHub's `user` record: its login and id alone, or null when it is no person's account the pin can hold. */
export function identityPerson(user): { login: string, id: number } | null {
  return user?.type === 'User' && isPersonLogin(user.login) && Number.isSafeInteger(user.id) && user.id > 0 ? { login: user.login, id: user.id } : null;
}
/** What the step prints of an organization's app: the first apply takes the signed-in account, so this line is what shows a wrong one. */
export const identityPersonLine = (owner: { login: string }, person: { login: string }) => `the organization ${owner.login} owns the app; only ${person.login}'s comments count as the owner's words. If that isn't you: sign gh in as yourself, move ~/.pact/github.json aside, and apply again.`;
/** The way out when `gh` is signed in as an organization, a bot or an account that can't be the person. */
export const IDENTITY_PERSON_NEXT = 'NEXT: the owner signs gh in as themselves, in their own terminal: gh auth login; then run the dry run again and apply with the command it prints.';
/** The way out when the pin names a person and GitHub no longer calls the app's owner an organization. */
export const IDENTITY_NO_ORGANIZATION_NEXT = "NEXT: whose words count is the owner's choice, so an agent session stops here and tells the owner. The owner checks on GitHub who owns the app, and only if no organization does, moves ~/.pact/github.json aside; then run the dry run again: node gates/install.mjs.";
/** The way out when `gh` can't read the app: GitHub may hide an organization's private app from a member who doesn't manage it. */
export const IDENTITY_APP_UNSEEN_NEXT = "NEXT: the owner checks, in their own terminal (gh auth status), which account gh is signed in as, and for an organization's private app, asks an owner there to make them a manager of it; then run the dry run again and apply with the command it prints. With no sign-in, they run gh auth login there first.";

/**
 * github.json's next text with one provider's app pinned (PACT-287 S3.D6), the other providers kept, or a refusal
 * ({ rule, why }) when the file already pins another owner or another person, or pins a person where none is given
 * now, so a pinned person is never dropped. `person` is null for a personal app.
 */
export function identityPinNext(text: string | null, owner: { login: string, id: number }, person: { login: string, id: number } | null, provider: string, app: { app_id: number, slug: string, bot_login: string, bot_id: number }) {
  const was = text === null ? null : identityPin(text);
  if (was && was.owner.id !== owner.id) return { refusal: { rule: 'identity-pin-owner', why: '.pact/github.json pins another owner than the account that owns this app.' } };
  if (person && was?.person && was.person.id !== person.id) return { refusal: { rule: 'identity-pin-person', why: `.pact/github.json pins ${was.person.login} as the person whose words count, and gh is signed in as ${person.login}.` } };
  if (!person && was?.person) return { refusal: { rule: 'identity-pin-person', why: `.pact/github.json pins ${was.person.login} as the person whose words count, and GitHub doesn't say an organization owns this app.`, next: IDENTITY_NO_ORGANIZATION_NEXT } };
  const apps = { ...(was ? was.apps : {}), [provider]: app };
  const sorted = Object.fromEntries(PIN_PROVIDERS.filter(p => Object.hasOwn(apps, p)).map(p => [p, apps[p]]));
  return { text: `${JSON.stringify({ owner, ...(person ? { person } : {}), apps: sorted }, null, 2)}\n` };
}

/** One gitconfig value: raw when plain, else quoted with " and \ escaped. */
function iniValue(v, force = false) {
  if (/[\r\n\0]/.test(v)) refuse('identity-gitconfig', 'the agent gitconfig would hold a line break.');
  return force || /["\\#;]|^\s|\s$/.test(v) ? `"${v.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"` : v;
}

/** The agent gitconfig's last pact line: the owner's own lines below it are kept. */
/**
 * The agent gitconfig the apply writes before the env keys that name it, where none exists yet: the empty helper
 * reset alone, so git under the keys asks no credential helper at all until the identity step writes the whole file.
 * A GIT_CONFIG_GLOBAL naming a missing file would leave the system's helpers to answer as the owner.
 */
export const IDENTITY_GITCONFIG_PLACEHOLDER = '[credential]\n\thelper =\n';
export const IDENTITY_OWNER_MARKER = '# pact: the lines below are yours; setup and refresh keep them';
/** Whether `p` is a helper path the agent gitconfig may name: absolute, with no quote or control character. */
export const helperPathOk = p => typeof p === 'string' && /^(?:[A-Za-z]:[\\/]|\/)/.test(p) && !/["\p{Cc}]/u.test(p);
/** The helper line's value: gh-app-auth's binary by absolute path, run as its credential helper. */
export const identityHelper = binary => `!"${slashed(binary)}" git-credential`;

/**
 * The agent gitconfig's pact part (PACT-287 S3.D3): the owner's own config included, then the bot as user, author
 * and committer with signing off, then an empty helper that clears every helper set before it, so git never falls
 * back to the owner, and gh-app-auth's helper for https://github.com only. `userHome` is the home folder; `xdg` is
 * whether the XDG config exists; `binary` is gh-app-auth's absolute path.
 */
export function identityGitconfigText({ userHome, binary, app, xdg }: { userHome: string, binary: string, app: { bot_login: string, bot_id: number }, xdg: boolean }) {
  const h = homeOf(userHome);
  if (!helperPathOk(binary)) refuse('identity-gitconfig', "gh-app-auth's path is not one the agent gitconfig can name (an absolute path with no quote or control character).");
  const bot = [`\tname = ${iniValue(app.bot_login)}`, `\temail = ${iniValue(`${app.bot_id}+${app.bot_login}@users.noreply.github.com`)}`];
  return [
    '[include]',
    `\tpath = ${iniValue(`${h}/.gitconfig`)}`,
    ...(xdg ? [`\tpath = ${iniValue(`${h}/.config/git/config`)}`] : []),
    '[user]',
    ...bot,
    '[author]',
    ...bot,
    '[committer]',
    ...bot,
    '[commit]',
    '\tgpgsign = false',
    '[credential]',
    '\thelper =',
    '[credential "https://github.com"]',
    `\thelper = ${iniValue(identityHelper(binary), true)}`,
    '\tuseHttpPath = true',
    IDENTITY_OWNER_MARKER,
    '',
  ].join('\n');
}

/** The agent gitconfig, each CRLF read as LF as git reads it, split at its marker: the pact's part, through the marker line, and the owner's lines after it ('' with no marker). */
export function identityGitconfigSplit(text) {
  const whole = text.replaceAll('\r\n', '\n');
  const end = `\n${IDENTITY_OWNER_MARKER}\n`;
  const at = whole.indexOf(end);
  return at < 0 ? { pact: whole, owner: '', marked: false } : { pact: whole.slice(0, at + end.length), owner: whole.slice(at + end.length), marked: true };
}

/**
 * The sections in the owner's lines below the marker that the install refuses (PACT-287 S3.D3), by section name
 * only, never a subsection or a value: a key before any section (it would join the pact's last section), and any
 * credential, url, http, include or includeIf section, except a credential section for https and one host other
 * than github.com; and, by key, core.askPass and core.sshCommand however spelled. Empty when none.
 */
export function identityOwnerLinesRefused(owner) {
  const found = new Set();
  const lines = owner.split(/\r?\n/);
  const firstKey = lines.find(l => !/^\s*(?:[#;].*)?$/.test(l));
  if (firstKey !== undefined && !/^\s*\[/.test(firstKey)) found.add('a key before any section');
  let section = null;
  for (const l of lines) {
    let rest = l;
    for (const m of l.matchAll(/\[\s*([^\]\s"]+)\s*(?:"((?:[^"\\]|\\.)*)")?\s*\]/g)) {
      const name = m[1].toLowerCase();
      section = m[2] === undefined ? name : `${name} "`;
      rest = l.slice((m.index ?? 0) + m[0].length);
      if (!/^(?:credential|url|http|include|includeif)(?:\.|$)/.test(name)) continue;
      if (name === 'credential' && m[2] !== undefined && otherHttpsHost(m[2])) continue;
      found.add(name.split('.')[0] === 'includeif' ? 'includeIf' : name.split('.')[0]);
    }
    const key = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*(?:=|$|[#;])/.exec(rest)?.[1]?.toLowerCase();
    if (key === undefined) continue;
    const dotted = section === 'core' ? key : section?.startsWith('core.') ? `${section.slice(5)}.${key}` : null;
    if (dotted === 'askpass') found.add('core.askPass');
    if (dotted === 'sshcommand') found.add('core.sshCommand');
  }
  return [...found].sort();
}
/** The record of what the identity step wrote, which the guard checks before each call (PACT-287 S3.D11). */
export const IDENTITY_RECORD_REL = '.pact/identity.json';
/** Whether a value is the record's `programs` entry: gh's and gh-app-auth's absolute paths, which the poster runs. */
export const identityProgramsOk = (v: unknown) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 2 &&
  ['gh', 'gh-app-auth'].every(k => typeof ((v as Record<string, unknown>))[k] === 'string' && /^(?:[A-Za-z]:[\\/]|\/)[^\0-\x1f]*$/.test((v as Record<string, string>)[k]));
/**
 * The record's next text: each provider's sha256 of its agent gitconfig's pact part and of its gh-app-auth config,
 * with `provider`'s replaced and every other provider's well-formed entry kept, and `programs`, the absolute paths of
 * gh and gh-app-auth the step ran, given or kept (PACT-287 S3.D9). A record that doesn't read starts over.
 */
export function identityRecordNext(text: string | null, provider: string, entry: { gitconfig: string, config: string }, programs: { gh: string, 'gh-app-auth': string } | null = null) {
  let doc = null;
  try {
    doc = text === null ? null : JSON.parse(text);
  } catch {}
  const hex = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  const kept = doc !== null && typeof doc === 'object' && !Array.isArray(doc)
    ? Object.entries<any>(doc).filter(([p, e]) => GH_ENV_PROVIDERS.includes(p) && p !== provider && e !== null && typeof e === 'object' && Object.keys(e).length === 2 && hex(e.gitconfig) && hex(e.config))
    : [];
  const all = Object.fromEntries([...kept, [provider, { gitconfig: entry.gitconfig, config: entry.config }]].sort(([a], [b]) => (a < b ? -1 : 1)));
  const was = doc !== null && typeof doc === 'object' && !Array.isArray(doc) && identityProgramsOk(doc.programs) ? doc.programs : null;
  const ran = programs ?? was;
  if (ran !== null) all.programs = { gh: ran.gh, 'gh-app-auth': ran['gh-app-auth'] };
  return `${JSON.stringify(all, null, 2)}\n`;
}
/** Whether a credential URL is https and one plain host other than github.com, with no user, port, path or wildcard. */
const otherHttpsHost = u => {
  const m = /^https:\/\/([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)\/?$/.exec(u);
  if (!m) return false;
  const host = m[1].toLowerCase();
  return host !== 'github.com' && !host.endsWith('.github.com');
};

/**
 * The read-back's verdict (PACT-287 S3.D3), from `git config -z --get-regexp ^credential\..*helper$` under the agent
 * environment: null when the helpers git runs for https://github.com are exactly `helper` and the generic list ends
 * in the empty reset, else the part that differs, in words that print no value.
 */
export function identityReadBack(text: string, helper: string) {
  const entries = text.split('\0').filter(e => e !== '').map(e => {
    const nl = e.indexOf('\n');
    return nl < 0 ? { key: e.toLowerCase(), value: '' } : { key: e.slice(0, nl).toLowerCase(), value: e.slice(nl + 1) };
  });
  const generic = entries.filter(e => e.key === 'credential.helper');
  if (!generic.length || generic.at(-1)?.value !== '') return 'the generic credential helper list does not end in the empty reset';
  // A helper scoped to another host never runs for github.com; every other one may.
  const applies = entries.filter(e => {
    if (e.key === 'credential.helper') return true;
    const m = /^credential\.(.+)\.helper$/.exec(e.key);
    return m !== null && !otherHttpsHost(m[1]);
  });
  const lastReset = applies.map(e => e.value).lastIndexOf('');
  const runs = applies.slice(lastReset + 1).map(e => e.value);
  return runs.length === 1 && runs[0] === helper ? null : `git would run ${runs.length} helper(s) for https://github.com, not gh-app-auth's alone`;
}

/**
 * The rewrites of a github.com address (`insteadOf`, `pushInsteadOf`) in `git config -z --global --includes
 * --get-regexp` output, so every file the global config includes counts: a count, never a value.
 */
export function githubRewritesFromGit(text) {
  let n = 0;
  for (const e of text.split('\0')) {
    const nl = e.indexOf('\n');
    if (nl < 0) continue;
    if (/^url\..*\.(?:push)?insteadof$/i.test(e.slice(0, nl)) && /github\.com/i.test(e.slice(nl + 1))) n += 1;
  }
  return n;
}

/**
 * The app `gh app-auth list --format json` reports for one config (PACT-287 S3.D5), or a refusal: exactly one app,
 * no personal access token, a numeric app id and a slug-shaped name. Setup run again adds an entry beside the
 * install's, so one app may have several. `setup` is the newest entry setup wrote, which names an installation, in
 * the form an older version reads, or null.
 */
export function identityListApp(text, provider): { app: { name: string, app_id: number, source: string }, setup: { installation: number, pattern: string } | null } | { refusal: { rule: string, why: string } } {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return { refusal: { rule: 'identity-config', why: `gh-app-auth's list for ${provider} is not the JSON it prints.` } };
  }
  const apps = doc?.github_apps;
  const pats = doc?.pats;
  if (!Array.isArray(apps) || apps.length === 0 || apps.some(a => a?.app_id !== apps[0]?.app_id || a?.name !== apps[0]?.name) || (pats !== null && pats !== undefined && (!Array.isArray(pats) || pats.length > 0))) return { refusal: { rule: 'identity-config', why: `${provider}'s gh-app-auth config must hold exactly one app and nothing else.` } };
  const a = apps[0];
  if (!Number.isSafeInteger(a?.app_id) || a.app_id <= 0 || typeof a.name !== 'string' || !PIN_SLUG_RE.test(a.name)) return { refusal: { rule: 'identity-config', why: `${provider}'s gh-app-auth config must name the app by its slug, with its app id.` } };
  const setup = apps.findLast(e => Number.isSafeInteger(e.installation_id) && e.installation_id > 0 && e.patterns?.length === 1 && /^github\.com\/[a-z0-9-]+\/$/.test(e.patterns[0]));
  return { app: { name: a.name, app_id: a.app_id, source: apps.every(e => e.private_key_source === 'keyring') ? 'keyring' : '' }, setup: setup ? { installation: setup.installation_id, pattern: setup.patterns[0] } : null };
}

/**
 * gh-app-auth's config for one app, its key in the keyring. The install's own entry covers github.com and names no
 * installation (0), so gh-app-auth asks GitHub for the repository's on every call: GitHub alone decides where the app
 * works. Setup always records one installation, so the install writes this over what setup wrote.
 */
export const ghAppAuthConfigText = (app: { name: string, app_id: number }, { installation, pattern }: { installation: number, pattern: string } = { installation: 0, pattern: 'github.com/' }) => `version: "1"
github_apps:
  - name: "${app.name}"
    app_id: ${app.app_id}
    installation_id: ${installation}
    private_key_source: keyring
    patterns:
      - "${pattern}"
`;
/** Where the install keeps the entry setup wrote, for going back to a version that reads only that one. */
export const ghAppAuthSetupRel = (provider: string) => `.pact/gh-app-auth/setup/${provider}.yml`;

/**
 * The checks on a public `apps/<slug>` read (PACT-287 S3.D6): its id is the config's app id, it names the
 * account that owns it, and it takes no webhook event. Its permissions are the owner's to grant, so any pass (ADR 0216). The first
 * that fails, as { rule, why } naming no value, or null.
 */
export function identityAppProblem(app, appId) {
  if (typeof app?.owner?.login !== 'string' || !Number.isSafeInteger(app.owner.id)) return { rule: 'identity-read', why: "GitHub's answer for the app is not one the install reads." };
  if (app.id !== appId) return { rule: 'identity-app-id', why: "the app GitHub names by this slug has another app id than the config's." };
  if (!Array.isArray(app.events) || app.events.length > 0) return { rule: 'identity-app-events', why: 'the app subscribes to webhook events; an agent app takes none.' };
  return null;
}

/** gh's manifest for a binary extension, its top-level `key: value` lines, or null. */
export function ghManifest(text) {
  const out = {};
  for (const l of text.split(/\r?\n/)) {
    const m = /^([a-z]+):\s*(.*?)\s*$/.exec(l);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return Object.keys(out).length ? out : null;
}
/** Whether gh's manifest records a pinned install of GH_APP_AUTH's tag from its repository. */
export const ghManifestPinned = m => m !== null && m.owner === GH_APP_AUTH.owner && m.name === GH_APP_AUTH.name && (m.host ?? 'github.com') === 'github.com' && m.tag === GH_APP_AUTH.tag && m.ispinned === 'true';
