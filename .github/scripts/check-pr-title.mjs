// Pull request title, version-move (PACT-238), lens-block (PACT-73) and ticket (PACT-428) check.
// Runs in .github/workflows/pr-title.yml against base.sha with read-only API access.
import { fileURLToPath } from 'node:url';

const API_BASE = 'https://api.github.com';
const WEB_FLOW_ID = 19864447;
const RELEASE_BOT_LOGIN = 'github-actions[bot]';
const DEPENDABOT_LOGIN = 'dependabot[bot]';
const MANIFEST_FILE = '.release-please-manifest.json';
const PACKAGE_FILE = 'package.json';
const PER_PAGE = 100;
const MAX_PAGES = 20;

const TITLE_RE = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([A-Za-z0-9_./-]+\))?(!)?: \S/;
const RELEASE_TITLE_RE = /^chore\(main\): release ((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const BREAKING_FOOTER_RE = /(?:^|\n)\s*BREAKING[ -]CHANGE(?::|\s+#)/i;
const FORCING_MARKER_RE = /(?:^|\n)\s*(?:Release-As\s*:|BEGIN_COMMIT_OVERRIDE\b|END_COMMIT_OVERRIDE\b)/i;

const TICKET_RE = /\bPACT-\d+\b/gi;
const SCOPE_RE = /^[a-z]+\(([^)]*)\)!?:/i;
const TICKET_LIST = 'PACT-\\d+\\b(?:(?:,| and|, and) *PACT-\\d+\\b)*';
const CLOSES_RE = new RegExp(`^\\s*(?:[-*+] +)?Closes (${TICKET_LIST})`, 'i');
const STAYS_OPEN_RE = new RegExp(`^\\s*(?:[-*+] +)?Part of (${TICKET_LIST}),? which stays? open: *[^\\s<]`, 'i');
/** The tickets in the refusal's example, which the refusal swaps for the ones it names. */
const EXAMPLE_TICKETS = 'PACT-1, PACT-2';

const LENS_PAIRS = ['Spec pair', 'QA pair', 'Standards pair', 'Security pair'];

/** Next steps for every refusal rule this script can print. */
export const NEXT_FOR = Object.freeze({
  'pr-title/env': 'NEXT: run this check from .github/workflows/pr-title.yml with GITHUB_TOKEN, GITHUB_REPOSITORY, OWNER_ID, ACTOR_ID, PR_NUMBER and DISPATCH_SHA set.',
  'pr-title/api': 'NEXT: check the GitHub API error above and re-run the pr-title workflow.',
  'pr-title/incomplete': 'NEXT: split the pull request so its files, commits and events fit within the check limits, then re-run.',
  'pr-title/head-moved': 'NEXT: wait for the pull request check on the latest head commit to run instead of re-running an older commit.',
  'pr-title/format': 'NEXT: retitle the pull request as <type>(<scope>): <subject> (for example, feat(PACT-238): describe the change).',
  'pr-title/breaking-owner': 'NEXT: remove "!" from the title, or have the repository owner apply the breaking change title.',
  'pr-title/forcing-footer': 'NEXT: remove BREAKING CHANGE footers, Release-As lines and commit-override markers, then re-run.',
  'pr-title/version-not-release': 'NEXT: revert version edits in package.json and .release-please-manifest.json; only a verified release-please pull request may bump versions.',
  'pr-title/version-commit': 'NEXT: do not push unverified or non-release commits onto a release-please branch; close and recreate the release pull request instead.',
  'pr-title/version-step': 'NEXT: adjust the release pull request so it moves package.json and .release-please-manifest.json by exactly one patch, minor or major step matching the title.',
  'pr-title/lenses': 'NEXT: edit the pull request body so each of the four pairs has one line, such as "- QA pair: ran, <where its record is>" or "- QA pair: skipped, <why>" (the block is in .github/pull_request_template.md); saving the edit runs this check again.',
  'pr-title/tickets': `NEXT: start a line of the pull request body with "Closes ${EXAMPLE_TICKETS}" for the tickets this pull request finishes, and a line with "Part of ${EXAMPLE_TICKETS}, which stays open: <why>" for those with more to come, each ticket on one of the two and not both; saving the edit runs this check again.`,
});

const refuse = (rule, message) => ({
  ok: false,
  rule,
  lines: [`REFUSED ${rule}: ${message}`, NEXT_FOR[rule]],
});

const parseSemver = v => {
  if (typeof v !== 'string') return null;
  const m = SEMVER_RE.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

const isSingleStep = (from, to) => {
  if (!from || !to) return false;
  const [a, b, c] = from;
  const [x, y, z] = to;
  return (x === a && y === b && z === c + 1)
    || (x === a && y === b + 1 && z === 0)
    || (x === a + 1 && y === 0 && z === 0);
};

const parseNextLink = header => {
  if (!header) return null;
  for (const part of header.split(',')) {
    const m = /<([^>]+)>\s*;\s*rel="next"/.exec(part.trim());
    if (m) return m[1];
  }
  return null;
};

const SHA_RE = /^[0-9a-f]{40}$/;

/**
 * Creates a read-only GitHub REST API client pinned to `base` (defaulting to
 * https://api.github.com) with redirect: 'error' and pagination.
 */
export function makeApi({ token, repo, base = API_BASE, fetchImpl = fetch }) {
  const baseUrl = new URL(base);
  if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== '127.0.0.1') {
    throw new Error(`refused non-https API base ${baseUrl.origin}`);
  }
  const origin = baseUrl.origin;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'the-pact-pr-title-check',
  };

  async function readJson(res, pathname) {
    try {
      return await res.json();
    } catch {
      throw new Error(`GitHub API invalid JSON on ${pathname}`);
    }
  }

  async function requestJson(url) {
    const parsed = new URL(url);
    if (parsed.origin !== origin) {
      throw new Error(`refused cross-origin request to ${parsed.origin}`);
    }
    const res = await fetchImpl(parsed.toString(), { headers, redirect: 'error' });
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status} on ${parsed.pathname}`);
    }
    const data = await readJson(res, parsed.pathname);
    return { data, next: parseNextLink(res.headers.get('link')) };
  }

  async function listPaged(path, expectedCount = null) {
    const out = [];
    let url = `${base}${path}${path.includes('?') ? '&' : '?'}per_page=${PER_PAGE}`;
    let pages = 0;
    while (url) {
      if (pages >= MAX_PAGES) {
        return { incomplete: true, reason: `${path} exceeded ${MAX_PAGES} pages`, items: out };
      }
      pages += 1;
      const { data, next } = await requestJson(url);
      if (!Array.isArray(data)) {
        throw new Error(`expected array from ${path}`);
      }
      out.push(...data);
      url = next;
    }
    if (expectedCount !== null && out.length < expectedCount) {
      return { incomplete: true, reason: `${path} returned ${out.length} items, expected at least ${expectedCount}`, items: out };
    }
    return { incomplete: false, items: out };
  }

  async function getFileText(path, ref) {
    const url = `${base}/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`;
    const parsed = new URL(url);
    if (parsed.origin !== origin) {
      throw new Error(`refused cross-origin request to ${parsed.origin}`);
    }
    const res = await fetchImpl(parsed.toString(), { headers, redirect: 'error' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub API ${res.status} on ${parsed.pathname}`);
    const data = await readJson(res, parsed.pathname);
    if (data?.encoding !== 'base64' || typeof data.content !== 'string') {
      throw new Error(`unexpected contents payload for ${path} at ${ref}`);
    }
    return Buffer.from(data.content, 'base64').toString('utf8');
  }

  return {
    getPull: async number => (await requestJson(`${base}/repos/${repo}/pulls/${number}`)).data,
    listFiles: async (number, expected) => listPaged(`/repos/${repo}/pulls/${number}/files`, expected),
    listCommits: async (number, expected) => listPaged(`/repos/${repo}/pulls/${number}/commits`, expected),
    listEvents: async number => listPaged(`/repos/${repo}/issues/${number}/events`, null),
    getFileText,
  };
}

const fileTouched = (files, target) => files.some(f => f.filename === target || f.previous_filename === target);

const parseJsonVersion = (text, file) => {
  if (text === null) return null;
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (file === PACKAGE_FILE) return typeof obj?.version === 'string' ? obj.version : null;
  if (file === MANIFEST_FILE) return typeof obj?.['.'] === 'string' ? obj['.'] : null;
  return null;
};

const isVerifiedReleaseCommit = (commit, botId, ownerId) => {
  const verified = commit?.commit?.verification?.verified === true;
  const authorId = commit?.author?.id;
  const committerId = commit?.committer?.id;
  if (!Number.isInteger(botId) || !Number.isInteger(ownerId) || !Number.isInteger(authorId) || !Number.isInteger(committerId)) {
    return false;
  }
  const authorOk = authorId === botId || authorId === ownerId;
  const committerOk = committerId === WEB_FLOW_ID || committerId === ownerId;
  return verified && authorOk && committerOk;
};

/**
 * The lens pairs a pull request body doesn't account for, each with what is
 * wrong. A pair needs exactly one line, so a copied example can't stand in for
 * the real one, and text that opens with a tag, such as an unfilled <where>,
 * is no answer: GitHub shows it as nothing. A link in angle brackets is one.
 * Whether a reason is good is for the person merging.
 */
function lensProblems(body) {
  const lines = body.split(/\r?\n/);
  return LENS_PAIRS.flatMap(pair => {
    const start = new RegExp(`^\\s*[-*+]\\s+${pair}:`, 'i');
    const own = lines.filter(l => start.test(l));
    if (own.length === 0) return [`${pair} has no line starting "- ${pair}:"`];
    if (own.length > 1) return [`${pair} has ${own.length} lines`];
    return /^\s*(?:ran|skipped),\s*(?:<https?:|[^\s<])/i.test(own[0].replace(start, '')) ? [] : [`${pair} doesn't say "ran" and where its record is, or "skipped" and why`];
  });
}

/**
 * The tickets a pull request works on that its body neither closes nor keeps
 * open. Worked on means named in the title, which Linear links by itself, or in
 * a commit subject's scope. Anywhere else a ticket is background, or this check
 * would refuse pull requests that only mention one.
 */
function openTickets(title, commits, body) {
  const tickets = s => (s.match(TICKET_RE) ?? []).map(t => t.toUpperCase());
  const scopes = commits.map(c => SCOPE_RE.exec(String(c?.commit?.message ?? '').split('\n')[0])?.[1] ?? '');
  const accounted = body.split(/\r?\n/).flatMap(l => tickets((CLOSES_RE.exec(l) ?? STAYS_OPEN_RE.exec(l))?.[1] ?? ''));
  return [...new Set([title, ...scopes].flatMap(tickets))].filter(t => !accounted.includes(t));
}

/**
 * Evaluates a pull request against title, breaking-change, version-move,
 * lens-block and ticket rules.
 */
export function judge({
  pull,
  files,
  commits,
  events = [],
  ownerId,
  actorId,
  baseVersions = {},
  headVersions = {},
}) {
  const title = typeof pull?.title === 'string' ? pull.title : '';
  const m = TITLE_RE.exec(title);
  if (!m) {
    return refuse('pr-title/format', `pull request title ${JSON.stringify(title)} is not a Conventional Commit title`);
  }

  const releaseMatch = RELEASE_TITLE_RE.exec(title);
  const isReleaseBranch = typeof pull?.head?.ref === 'string' && pull.head.ref.startsWith('release-please--');
  const isReleaseBot = pull?.user?.login === RELEASE_BOT_LOGIN;
  const isReleaseCandidate = Boolean(releaseMatch && isReleaseBranch && isReleaseBot);
  const commitsVerified = commits.length > 0 && commits.every(c => isVerifiedReleaseCommit(c, pull.user?.id, ownerId));
  const isVerifiedReleasePr = isReleaseCandidate && commitsVerified;

  // Owner-only breaking '!' in title, checking the author, triggering actor, and latest rename event.
  if (m[3] === '!') {
    const renameEvents = events.filter(e => e?.event === 'renamed');
    const lastRenamerId = renameEvents.length ? renameEvents[renameEvents.length - 1]?.actor?.id : pull?.user?.id;
    if (pull?.user?.id !== ownerId || actorId !== ownerId || lastRenamerId !== ownerId) {
      return refuse('pr-title/breaking-owner', 'only the repository owner may use "!" in a pull request title');
    }
  }

  // Footer-anchored BREAKING CHANGE and forcing markers across commits (and PR body unless verified release-please PR).
  const body = typeof pull?.body === 'string' ? pull.body : '';
  if (!isVerifiedReleasePr && (BREAKING_FOOTER_RE.test(body) || FORCING_MARKER_RE.test(body))) {
    return refuse('pr-title/forcing-footer', 'pull request body contains a BREAKING CHANGE footer or release forcing marker');
  }
  for (const c of commits) {
    const msg = typeof c?.commit?.message === 'string' ? c.commit.message : '';
    if (BREAKING_FOOTER_RE.test(msg) || FORCING_MARKER_RE.test(msg)) {
      return refuse('pr-title/forcing-footer', `commit ${c.sha ?? ''} contains a BREAKING CHANGE footer or release forcing marker`);
    }
  }

  // Version-move checks on package.json and .release-please-manifest.json.
  const versionFiles = [PACKAGE_FILE, MANIFEST_FILE].filter(f => fileTouched(files, f));
  const changedVersions = versionFiles.filter(f => {
    const b = baseVersions[f] ?? null;
    const h = headVersions[f] ?? null;
    return b !== h || h === undefined || b === undefined;
  });

  if (changedVersions.length > 0) {
    if (!isReleaseCandidate) {
      return refuse('pr-title/version-not-release', `only a release-please pull request may change versions (${changedVersions.join(', ')})`);
    }
    if (!commitsVerified) {
      return refuse('pr-title/version-commit', 'every commit on a release-please pull request must be verified and authored/committed by the bot, web-flow, or owner');
    }
    const targetVersion = releaseMatch[1];
    const targetParts = parseSemver(targetVersion);
    for (const f of [PACKAGE_FILE, MANIFEST_FILE]) {
      const hasHead = Object.hasOwn(headVersions, f);
      const from = baseVersions[f];
      const to = headVersions[f];
      if (!changedVersions.includes(f)) {
        if (hasHead && to !== null && to !== targetVersion) {
          return refuse('pr-title/version-step', `${f} version (${String(to)}) does not match release title ${targetVersion}`);
        }
        continue;
      }
      if (from === undefined || to === undefined || to !== targetVersion) {
        return refuse('pr-title/version-step', `${f} version (${String(to)}) does not match release title ${targetVersion}`);
      }
      if (from !== null && !isSingleStep(parseSemver(from), targetParts)) {
        return refuse('pr-title/version-step', `${f} version move ${from} -> ${to} is not a single patch, minor or major step`);
      }
    }
  }

  // A draft's lenses may not have run yet, and the two bots write their own bodies.
  if (!pull?.draft && !isReleaseCandidate && pull?.user?.login !== DEPENDABOT_LOGIN) {
    const problems = lensProblems(body);
    if (problems.length > 0) return refuse('pr-title/lenses', `the pull request body doesn't account for every lens pair: ${problems.join('; ')}`);
    const open = openTickets(title, commits, body);
    if (open.length > 0) {
      const { lines: [refused, next], ...rest } = refuse('pr-title/tickets', `the pull request body neither closes nor keeps open: ${open.join(', ')}`);
      return { ...rest, lines: [refused, next.replaceAll(EXAMPLE_TICKETS, open.join(', '))] };
    }
  }

  return { ok: true, lines: [`pr-title: pass (${JSON.stringify(title)})`] };
}

/** CLI entry point for .github/workflows/pr-title.yml. */
export async function main({ env = process.env, fetchImpl = fetch, out = s => console.log(s) } = {}) {
  const token = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  const ownerRaw = env.OWNER_ID;
  const actorRaw = env.ACTOR_ID;
  const prRaw = env.PR_NUMBER;
  const dispatchSha = env.DISPATCH_SHA;
  const ownerId = ownerRaw ? Number(ownerRaw) : NaN;
  const actorId = actorRaw ? Number(actorRaw) : NaN;
  const prNumber = prRaw ? Number(prRaw) : NaN;
  if (
    !token
    || !repo
    || !Number.isInteger(ownerId) || ownerId < 1
    || !Number.isInteger(actorId) || actorId < 1
    || !Number.isInteger(prNumber) || prNumber < 1
    || typeof dispatchSha !== 'string' || !SHA_RE.test(dispatchSha)
  ) {
    const r = refuse('pr-title/env', 'missing or invalid required workflow environment variables');
    r.lines.forEach(out);
    return 1;
  }

  const api = makeApi({ token, repo, base: API_BASE, fetchImpl });
  let pull;
  let filesRes;
  let commitsRes;
  let eventsRes;
  try {
    pull = await api.getPull(prNumber);
    if (pull?.head?.sha !== dispatchSha) {
      const r = refuse('pr-title/head-moved', `pull request head ${String(pull?.head?.sha)} does not match dispatched commit ${dispatchSha}`);
      r.lines.forEach(out);
      return 1;
    }
    filesRes = await api.listFiles(prNumber, pull.changed_files ?? null);
    commitsRes = await api.listCommits(prNumber, pull.commits ?? null);
    eventsRes = await api.listEvents(prNumber);
    const afterPull = await api.getPull(prNumber);
    if (afterPull?.head?.sha !== dispatchSha) {
      const r = refuse('pr-title/head-moved', `pull request head moved to ${String(afterPull?.head?.sha)} during check of ${dispatchSha}`);
      r.lines.forEach(out);
      return 1;
    }
  } catch (e) {
    const r = refuse('pr-title/api', e instanceof Error ? e.message : String(e));
    r.lines.forEach(out);
    return 1;
  }

  if (filesRes.incomplete || commitsRes.incomplete || eventsRes.incomplete) {
    const why = [filesRes, commitsRes, eventsRes].filter(x => x.incomplete).map(x => x.reason).join('; ');
    const r = refuse('pr-title/incomplete', why);
    r.lines.forEach(out);
    return 1;
  }

  const baseVersions = {};
  const headVersions = {};
  try {
    const anyVersionTouched = [PACKAGE_FILE, MANIFEST_FILE].some(f => fileTouched(filesRes.items, f));
    if (anyVersionTouched) {
      for (const f of [PACKAGE_FILE, MANIFEST_FILE]) {
        baseVersions[f] = parseJsonVersion(await api.getFileText(f, pull.base.sha), f);
        headVersions[f] = parseJsonVersion(await api.getFileText(f, pull.head.sha), f);
      }
    }
  } catch (e) {
    const r = refuse('pr-title/api', e instanceof Error ? e.message : String(e));
    r.lines.forEach(out);
    return 1;
  }

  const result = judge({
    pull,
    files: filesRes.items,
    commits: commitsRes.items,
    events: eventsRes.items,
    ownerId,
    actorId,
    baseVersions,
    headVersions,
  });
  result.lines.forEach(out);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main();
}
