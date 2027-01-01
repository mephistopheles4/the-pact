// The builder page (#53, slice 7): builder/scriptorium.html. The page is never
// installed and is not gate code; the installer is the authority on what it
// saves. These tests read the page as text and hold it to its content policy,
// check its carried pact text against the repo, and run its own logic in
// node:vm, with no page, and through the renderer. A save installed by the
// install script is in builder-install.test.mts.
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import vm from 'node:vm';
import { VELLUM_PIN, EXAMPLE_BUILDER_REL, NEXT_FOR, PAGE_REL, PageRefused, buildPage, checkBuilder, loadBuilder, outProblem, pactData, partsThroughRenderer, personalPresets, personalPresetsDir, shippedPresets } from '../../builder/build.mts';
import { DEFAULT_PARTS, agentModelOf, installedPlaybook, modelChoiceOk, PART_MARKS, compileParts, compilePlaybook, compilePlaybooks, compileWorkflowGraph, copyParts, moveSkill, partsProblems, partsTexts, upgradeParts, wireSkill } from '../../builder/parts.mjs';
import { CLEANER_ASK, CLEANER_DENY, KIT_RULES_REL } from '../install-core.mts';
import { expectedCopySet } from '../install-files.mts';
import { isStaged } from '../install-request.mts';
import { BUILDER_KIT, PACT_COMMANDS, PACT_TOOLS } from '../shared.mts';
import { copyInstalled } from './gate-files.mts';
import { gateCode } from './gate-files.mts';
import { runCore } from './gate-run.mts';
import { savedBuilder, savedConfig, saveSetup, writePageFiles } from './page-save.mts';
import { REPO } from './text.mts';
import { tempDir } from './tree.mts';
import { timersNow, until } from './wait.mts';

const WIN = process.platform === 'win32';
const PAGE = readFileSync(join(REPO, PAGE_REL), 'utf8');
// The page's own script as the type check reads it (PACT-153 step 3); buildPage puts it into the page.
const MODULE = readFileSync(join(REPO, 'builder', 'scriptorium.mjs'), 'utf8');
const PAGE_NAME = basename(PAGE_REL);
// The page starts at Level 3 · Full, so a save from its start is the pact's default configuration (#183 T4a).
const DEFAULT_CONFIG = JSON.parse(readFileSync(join(REPO, 'builder', 'default-config', 'config.json'), 'utf8'));
// PACT-169: what the page saves at the default configuration: the default as its base, and its skill sources, which a save carries as they stand.
const AT_DEFAULT = { schema: 1, base: 'default', ...(DEFAULT_CONFIG.skills ? { skills: DEFAULT_CONFIG.skills } : {}) };
const sha256b64 = s => createHash('sha256').update(s, 'utf8').digest('base64');

// ------------------------------------------------------------ the page's checks

const CSP_META_RE = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/gi;
const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const STYLE_RE = /<style\b([^>]*)>([\s\S]*?)<\/style>/gi;

/** The page's markup with every script's and style's content taken out. */
const markupOf = html => html.replace(SCRIPT_RE, '<script$1></script>').replace(STYLE_RE, '<style$1></style>');

/** The policy's directives: name -> [source tokens]. */
function directives(content) {
  const out = new Map();
  for (const d of content.split(';')) {
    const [name, ...tokens] = d.trim().split(/\s+/);
    if (name) out.set(name.toLowerCase(), tokens);
  }
  return out;
}

/**
 * The pinned text of one design-system block in `text`, or null: its begin and
 * end marks must each appear exactly once, name the pin's commit, and stand in
 * order, with only whitespace before the begin mark (and, for a script, after
 * the end mark).
 */
function blockOf(text, name, whole, pin = VELLUM_PIN) {
  const begin = `/* vellum-${name}:begin ${pin.commit} */\n`;
  const end = `/* vellum-${name}:end */`;
  const count = piece => text.split(piece).length - 1;
  if (count(`vellum-${name}:begin`) !== 1 || count(`vellum-${name}:end`) !== 1 || count(begin) !== 1 || count(end) !== 1) return null;
  const i = text.indexOf(begin);
  const j = text.indexOf(end);
  if (j < i + begin.length || text.slice(0, i).trim() || (whole && text.slice(j + end.length).trim())) return null;
  const block = text.slice(i + begin.length, j);
  // Text the HTML parser would read as the end of its element, or as a comment, is not inert code.
  // The end mark's leading slash completes a closing tag the block ends in, so its first character is read too.
  if (/<\/(?:script|style)(?=[\s/>])|<!--/i.test(text.slice(i + begin.length, j + 1))) return null;
  return block;
}

/** Every URL-shaped match in `text` (a scheme URL, a CSS url( with its quote and any data:, or @import), and every protocol-relative start, counted. */
const URL_MATCH_RE = /[a-z][a-z0-9+.-]*:\/\/[^\s"'`)]*|\burl\s*\(\s*["']?(?:data:)?|@import\b|["'`(=]\s*\/\/[^/\s]/gi;
const urlCounts = text => {
  const seen = new Map();
  for (const m of text.matchAll(URL_MATCH_RE)) seen.set(m[0], (seen.get(m[0]) ?? 0) + 1);
  return JSON.stringify([...seen].sort());
};

/**
 * Every rule the page breaks, by code, in a fixed order. An empty list is a
 * pass. Each code has a planted bad page below that it is seen to catch. The
 * pinned design-system blocks (#427) are held by `pin` and by an allow-list of
 * the URL-shaped text each carries; every other check scans the whole page.
 */
function pageProblems(html, pin = VELLUM_PIN) {
  const found = new Set();
  const scripts = [...html.matchAll(SCRIPT_RE)];
  const styles = [...html.matchAll(STYLE_RE)];
  const metas = [...html.matchAll(CSP_META_RE)];
  const markup = markupOf(html);

  if (html.includes('\r')) found.add('cr');

  // The pinned code: the bundle opens the style, the behaviours are the second script, the pre-paint snippet is the first.
  const bundle = styles.length ? blockOf(styles[0][2], 'bundle', false, pin) : null;
  const behaviours = scripts.length > 1 ? blockOf(scripts[1][2], 'behaviours', true, pin) : null;
  if (bundle === null || behaviours === null || sha256b64(bundle) !== pin.bundle || sha256b64(behaviours) !== pin.behaviours || !scripts.length || scripts[0][2] !== pin.prepaint) found.add('pin');
  // Each pinned block may carry only the URL-shaped text the pin lists.
  for (const [name, block] of [['bundle', bundle], ['behaviours', behaviours]]) {
    if (block !== null && urlCounts(block) !== JSON.stringify([...pin.urls[name]].sort())) found.add('external-url');
  }
  const outside = text => text.replace(bundle ?? '\0', '').replace(behaviours ?? '\0', '');

  // No external URL: no scheme URL or protocol-relative URL anywhere, no
  // attribute that loads or sends anything, and no CSS that loads anything.
  if (/[a-z][a-z0-9+.-]*:\/\//i.test(outside(html))) found.add('external-url');
  if (/["'`(=]\s*\/\/[^/\s]/.test(outside(html))) found.add('external-url');
  if (/<[a-z][^>]*\s(?:src|href|action|formaction|srcset|poster|background|ping|data|codebase|manifest)\s*=/i.test(markup)) found.add('external-url');
  if (/<(?:link|base|iframe|frame|object|embed|img|audio|video|source|track|form|input[^>]*type\s*=\s*["']?image)\b/i.test(markup)) found.add('external-url');
  if (styles.some(s => /url\s*\(|@import/i.test(outside(s[2])))) found.add('external-url');

  if (/\bfetch\s*\(/.test(html)) found.add('fetch');
  if (/\bimport\s*\(/.test(html)) found.add('import');
  if (/\binnerHTML\b/.test(html)) found.add('innerHTML');
  if (/\b(?:outerHTML|insertAdjacentHTML|srcdoc|createContextualFragment|DOMParser|parseHTMLUnsafe|setHTMLUnsafe)\b|\bdocument\s*\.\s*write(?:ln)?\b/.test(html)) found.add('html-sink');
  if (/\b(?:XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|importScripts|SharedWorker|Worker\s*\()\b/.test(html)) found.add('network-api');

  // Three plain inline scripts (pre-paint, behaviours, the page's own), the first before the style, and one style.
  const styleAt = html.search(/<style\b/i);
  if (scripts.length !== 3 || scripts.some(x => x[1].trim() !== '') || (markup.match(/<script\b/gi) ?? []).length !== 3 || scripts[0].index > styleAt) found.add('scripts');
  if (styles.length !== 1 || styles[0][1].trim() !== '') found.add('styles');
  // No inline handler or style attribute: the policy would block them, and a page that relies on one is broken.
  if (/<[a-z][^>]*\s(?:on[a-z]+|style)\s*=/i.test(markup)) found.add('inline-attr');

  // One policy meta tag, right after the charset, before any script or style.
  // The browser applies every http-equiv meta: a second one written so the policy pattern misses it would stand beside the strict one.
  if ((html.match(/http-equiv/gi) ?? []).length !== 1) found.add('csp-decoy');
  if (metas.length !== 1) found.add('csp-missing');
  else {
    const at = html.indexOf(metas[0][0]);
    const charset = html.search(/<meta charset="utf-8">/i);
    const firstCode = Math.min(...[html.search(/<script\b/i), html.search(/<style\b/i)].filter(i => i >= 0));
    if (charset < 0 || charset > at || at > firstCode || /<meta\b/i.test(html.slice(charset + 1, at))) found.add('csp-order');
    const d = directives(metas[0][1]);
    const only = (name, want) => JSON.stringify(d.get(name) ?? null) === JSON.stringify(want);
    if (!only('default-src', ["'none'"])) found.add('default-src');
    if (!only('connect-src', ["'none'"])) found.add('connect-src');
    if ([...d.values()].some(tokens => tokens.some(t => t.toLowerCase() === "'unsafe-inline'"))) found.add('unsafe-inline');
    if (scripts.length && !only('script-src', scripts.map(x => `'sha256-${sha256b64(x[2])}'`))) found.add('script-hash');
    if (styles.length && !only('style-src', [`'sha256-${sha256b64(styles[0][2])}'`])) found.add('style-hash');
  }
  return [...found];
}

/** The page with its policy hashes (and carried data) rebuilt, as builder/build.mts writes it. */
const rehash = html => buildPage(REPO, html);

/** The page built with `code` added as the first line of its script's module, hashes rebuilt, so only the planted rule can fire. */
const inScript = code => buildPage(REPO, PAGE, undefined, [], null, MODULE.replace("\n'use strict';\n", `\n'use strict';\n${code}\n`));

/** The page with `markup` added at the start of its body. */
const inBody = markup => PAGE.replace('<body class="vl-paper">\n', `<body class="vl-paper">\n${markup}\n`);

/** The page's own script: the third, after the pre-paint snippet and the design system's behaviours (#427). */
const pageScript = html => [...html.matchAll(SCRIPT_RE)][2][2];

const BEGIN = name => `/* vellum-${name}:begin ${VELLUM_PIN.commit} */\n`;
const END = name => `/* vellum-${name}:end */`;
const policyOf = html => [...html.matchAll(CSP_META_RE)][0][1];
const withPolicy = (html, fn) => html.replace(CSP_META_RE, (m, c) => m.replace(c, fn(c)));

test('the page passes every check: no external URL, no fetch(, no import(, no innerHTML, a strict policy with hashes', () => {
  assert.deepEqual(pageProblems(PAGE), []);
  assert.match(policyOf(PAGE), /default-src 'none'/);
  assert.match(policyOf(PAGE), /connect-src 'none'/);
});

const BAD_PAGES: [string, () => string, string][] = [
  ['a script string holding an external URL', () => inScript("globalThis.u = 'https://example.invalid/x.json';"), 'external-url'],
  ['a protocol-relative URL', () => inScript("globalThis.u = '//example.invalid/x';"), 'external-url'],
  ['an image tag loading a URL', () => inBody('<img src="https://example.invalid/x.png" alt="">'), 'external-url'],
  ['a stylesheet link to a relative file', () => inBody('<link rel="stylesheet" href="x.css">'), 'external-url'],
  ['a CSS url() outside the bundle block', () => rehash(PAGE.replace(END('bundle'), `${END('bundle')}\nbody { background: url(x.png); }`)), 'external-url'],
  ['a fetch( call', () => inScript("fetch('x.json');"), 'fetch'],
  ['an import( call', () => inScript('import(globalThis.v);'), 'import'],
  ['an innerHTML write', () => inScript("document.body.innerHTML = '';"), 'innerHTML'],
  ['another HTML-writing call', () => inScript("document.body.insertAdjacentHTML('beforeend', '');"), 'html-sink'],
  ['a network API', () => inScript('const x = new XMLHttpRequest();'), 'network-api'],
  ['a script with an attribute beside the pinned code', () => PAGE.replace(`<script>\n${BEGIN('behaviours')}`, `<script type="text/javascript">\n${BEGIN('behaviours')}`), 'scripts'],
  ['a policy that leaves one script hash out', () => withPolicy(PAGE, c => c.replace(/(script-src )'sha256-[^']*' /, '$1')), 'script-hash'],
  ['a policy that lists a fourth script hash', () => withPolicy(PAGE, c => c.replace(/(script-src [^;]*)/, `$1 'sha256-${sha256b64('other')}'`)), 'script-hash'],
  ['an external script', () => PAGE.replace('<script>', '<script src="x.js">'), 'scripts'],
  ['an inline handler attribute', () => inBody('<button onclick="go()">Go</button>'), 'inline-attr'],
  ['a style attribute', () => inBody('<p style="color: red">x</p>'), 'inline-attr'],
  ['a missing policy', () => PAGE.replace(CSP_META_RE, ''), 'csp-missing'],
  ['a policy after the style and script', () => PAGE.replace(CSP_META_RE, '').replace('</style>', `</style>\n${[...PAGE.matchAll(CSP_META_RE)][0][0]}`), 'csp-order'],
  ["default-src not 'none'", () => withPolicy(PAGE, c => c.replace("default-src 'none'", "default-src 'self'")), 'default-src'],
  ['default-src missing', () => withPolicy(PAGE, c => c.replace("default-src 'none'; ", '')), 'default-src'],
  ["connect-src not 'none'", () => withPolicy(PAGE, c => c.replace("connect-src 'none'", 'connect-src *')), 'connect-src'],
  ['connect-src missing', () => withPolicy(PAGE, c => c.replace("; connect-src 'none'", '')), 'connect-src'],
  ["'unsafe-inline' for the script", () => withPolicy(PAGE, c => c.replace(/script-src '[^']*'/, "script-src 'unsafe-inline'")), 'unsafe-inline'],
  ["'unsafe-inline' beside the hash", () => withPolicy(PAGE, c => c.replace(/(script-src '[^']*')/, "$1 'unsafe-inline'")), 'unsafe-inline'],
  ['a script changed after its hash was taken', () => PAGE.replace("<script>\n'use strict';", '<script>\n"use strict";'), 'script-hash'],
  ['a script hash for other text', () => withPolicy(PAGE, c => c.replace(/script-src 'sha256-[^']*'/, `script-src 'sha256-${sha256b64('other')}'`)), 'script-hash'],
  ['a style changed after its hash was taken', () => PAGE.replace('\n* { box-sizing: border-box; }', '\n* { box-sizing: content-box; }'), 'style-hash'],
  ['a carriage return', () => PAGE.replace('<head>\n', '<head>\r\n'), 'cr'],
];

for (const [name, make, code] of BAD_PAGES) {
  test(`bad page: ${name} is caught (${code})`, () => {
    const bad = make();
    assert.notEqual(bad, PAGE, 'the plant changed nothing');
    assert.ok(pageProblems(bad).includes(code), `expected ${code}, got ${JSON.stringify(pageProblems(bad))}`);
  });
}

test('bad pages planted in the script fail only their own check, so each check is shown on its own', () => {
  for (const [code, line] of [
    ['fetch', "fetch('x.json');"],
    ['import', 'import(globalThis.v);'],
    ['innerHTML', "document.body.innerHTML = '';"],
  ]) {
    assert.deepEqual(pageProblems(inScript(line)), [code]);
  }
});

// ------------------------------------------------------------ the pinned design-system code (#427)

/** The page with the policy's script and style hashes recomputed from its content, so only the planted rule can fire. */
const withHashes = html => withPolicy(html, c => c
  .replace(/script-src [^;]*/, `script-src ${[...html.matchAll(SCRIPT_RE)].map(x => `'sha256-${sha256b64(x[2])}'`).join(' ')}`)
  .replace(/style-src [^;]*/, `style-src 'sha256-${sha256b64([...html.matchAll(STYLE_RE)][0][2])}'`));

/** A page with `text` added inside the `name` block, and the pin updated to its new hash, as a careless re-pin would. */
function repinned(name, text) {
  const bad = withHashes(PAGE.replace(BEGIN(name), `${BEGIN(name)}${text}`));
  const element = name === 'bundle' ? [...bad.matchAll(STYLE_RE)][0][2] : [...bad.matchAll(SCRIPT_RE)][1][2];
  const block = element.slice(element.indexOf(BEGIN(name)) + BEGIN(name).length, element.indexOf(END(name)));
  return [bad, { ...VELLUM_PIN, [name]: sha256b64(block) }];
}

/** The page with one byte of the `name` block changed, halfway in, so a hash over a trimmed block would not notice it. */
function midByte(html, name) {
  const from = html.indexOf(BEGIN(name)) + BEGIN(name).length;
  const at = from + ((html.indexOf(END(name)) - from) >> 1);
  return html.slice(0, at) + (html[at] === 'x' ? 'y' : 'x') + html.slice(at + 1);
}

const PIN_PLANTS: [string, (html: string) => string][] = [
  ['one byte changed inside the bundle', h => h.replace(BEGIN('bundle'), `${BEGIN('bundle')} `)],
  ['one byte changed inside the behaviours', h => h.replace(BEGIN('behaviours'), `${BEGIN('behaviours')} `)],
  ['the bundle edited, its marks and the constant left alone', h => h.replace(END('bundle'), ` ${END('bundle')}`)],
  ['the behaviours edited, its marks and the constant left alone', h => h.replace(END('behaviours'), ` ${END('behaviours')}`)],
  ['the bundle end mark missing', h => h.replace(END('bundle'), '')],
  // Only the mark count refuses these: the first end mark is still found, the bundle is not a whole script, and the block's hash still matches.
  ['the bundle end mark repeated after the block', h => h.replace(END('bundle'), `${END('bundle')}\n${END('bundle')}`)],
  ['a bundle begin mark after the block', h => h.replace(END('bundle'), `${END('bundle')}\n${BEGIN('bundle')}`)],
  ['one byte changed in the middle of the bundle', h => midByte(h, 'bundle')],
  ['one byte changed in the middle of the behaviours', h => midByte(h, 'behaviours')],
  ['the behaviours begin mark missing', h => h.replace(BEGIN('behaviours'), '')],
  ['the bundle begin mark doubled', h => h.replace(BEGIN('bundle'), `${BEGIN('bundle')}${BEGIN('bundle')}`)],
  ['the behaviours end mark doubled', h => h.replace(END('behaviours'), `${END('behaviours')}\n${END('behaviours')}`)],
  ['a mark naming another commit', h => h.replace(BEGIN('bundle'), BEGIN('bundle').replace(VELLUM_PIN.commit, '0000000'))],
  ['pre-paint text that differs from the constant', h => h.replace("'vellum-scheme'", "'x-scheme'")],
];

for (const [name, plant] of PIN_PLANTS) {
  test(`bad page: ${name} is refused by buildPage and reported as pin`, () => {
    const bad = plant(PAGE);
    assert.notEqual(bad, PAGE, 'the plant changed nothing');
    assert.throws(() => buildPage(REPO, bad), /design-system pin/);
    assert.ok(pageProblems(bad).includes('pin'), `expected pin, got ${JSON.stringify(pageProblems(bad))}`);
  });
}

// PACT-320 C2: the data goes in after bundling, escaped, so a title that would close the script stays text.
test('a builder file whose title would close the script builds a page whose script still parses and holds the title escaped', t => {
  const title = 'x</script><!--y';
  const page = buildPage(REPO, PAGE, builderFile(t, { ...GOOD, title }, GOOD_BLOCKS));
  assert.deepEqual(pageProblems(page), []);
  const script = pageScript(page);
  assert.ok(!/<\/script/i.test(script) && !script.includes('<!--y'), 'the title neither closes the script nor opens a comment in it');
  assert.ok(script.includes('x\\u003c/script>\\u003c!--y'), 'the title is carried, escaped');
  assert.equal(vm.runInContext(`${script}\n;PACT.title`, vm.createContext({ TextEncoder })), title);
});

test('a builder file holding the marks\' text does not make or break a mark: they are counted inside their own elements', t => {
  const title = `${BEGIN('bundle').trim()} ${END('behaviours')}`;
  const page = buildPage(REPO, PAGE, builderFile(t, { ...GOOD, title }, GOOD_BLOCKS));
  assert.ok(page.includes(title), 'the title is carried');
  assert.deepEqual(pageProblems(page), []);
});

// The script order and count: the pre-paint script before the style, exactly three plain scripts.
const SCRIPT_PLANTS: [string, (html: string) => string, RegExp][] = [
  ['the pre-paint script moved after the style', h => {
    const prepaint = `<script>${VELLUM_PIN.prepaint}</script>\n`;
    return h.replace(prepaint, '').replace('</style>\n', `</style>\n${prepaint}`);
  }, /pre-paint script must come before the style/],
  ['a fourth script with an attribute', h => h.replace('</body>', '<script type="module">1</script>\n</body>'), /another script/],
  ['a fourth plain script', h => h.replace('</body>', '<script>1</script>\n</body>'), /another script/],
  ['the pre-paint script missing', h => h.replace(`<script>${VELLUM_PIN.prepaint}</script>\n`, ''), /no pre-paint script/],
];

for (const [name, plant, refusal] of SCRIPT_PLANTS) {
  test(`bad page: ${name} is refused by buildPage and reported as scripts`, () => {
    const bad = plant(PAGE);
    assert.notEqual(bad, PAGE, 'the plant changed nothing');
    assert.throws(() => buildPage(REPO, bad), refusal);
    assert.ok(pageProblems(bad).includes('scripts'), `expected scripts, got ${JSON.stringify(pageProblems(bad))}`);
  });
}

// PACT-320 C3: the build bundles the module; an export, or an import that would not bundle, is refused.
test('bad module: an export, or an import that does not resolve in the page, is refused by buildPage', () => {
  for (const [line, re] of [["import { x } from './x.mjs';", /would not bundle/], ["import { readFileSync } from 'node:fs';", /would not bundle/], ['export const x = 1;', /exports/]] satisfies [string, RegExp][]) {
    const bad = MODULE.replace("\n'use strict';\n", `\n'use strict';\n${line}\n`);
    assert.notEqual(bad, MODULE, 'the plant changed nothing');
    assert.throws(() => buildPage(REPO, PAGE, undefined, [], null, bad), re, line);
  }
});

test('a new URL inside a pinned block is caught as external-url even when the hash constant is updated to match', () => {
  for (const name of ['bundle', 'behaviours']) {
    const [bad, pin] = repinned(name, '/* https://example.invalid/x */\n');
    assert.deepEqual(pageProblems(bad, pin), ['external-url'], name);
    assert.ok(pageProblems(bad).includes('pin'), `${name}: the real constants refuse it`);
  }
  const [bad, pin] = repinned('bundle', '.x { background: url(y.png); }\n');
  assert.deepEqual(pageProblems(bad, pin), ['external-url'], 'a CSS url( inside the bundle beyond the pinned zero count');
  const [badData, pinData] = repinned('bundle', '.x { background: url("data:image/svg+xml,x"); }\n');
  assert.deepEqual(pageProblems(badData, pinData), ['external-url'], 'a data:image/svg+xml url( inside the bundle is caught');
});

test('text a browser reads as the end of the element or a comment, inside a pinned block, is refused as pin even when the hash constant is updated', () => {
  for (const [name, text] of [['bundle', '/* </style > */\n'], ['bundle', '/* </STYLE/> */\n'], ['behaviours', '// </script >\n'], ['behaviours', '// <!--\n']]) {
    const [bad, pin] = repinned(name, text);
    assert.ok(pageProblems(bad, pin).includes('pin'), `${name}: ${text.trim()}`);
  }
  // Text ending in a closing tag's start: the end mark that follows completes it.
  const tail = withHashes(PAGE.replace(END('bundle'), `</style${END('bundle')}`));
  assert.notEqual(tail, PAGE);
  const element = [...tail.matchAll(STYLE_RE)][0][2];
  const block = element.slice(element.indexOf(BEGIN('bundle')) + BEGIN('bundle').length, element.indexOf(END('bundle')));
  assert.ok(pageProblems(tail, { ...VELLUM_PIN, bundle: sha256b64(block) as any }).includes('pin'), 'a bundle ending in </style');
});

test('a second policy written so the pattern misses it is caught as csp-decoy', () => {
  const bad = inBody("<meta HTTP-EQUIV='Content-Security-Policy' content=\"default-src *\">");
  assert.ok(pageProblems(bad).includes('csp-decoy'), JSON.stringify(pageProblems(bad)));
  assert.ok(!pageProblems(PAGE).includes('csp-decoy'));
});

test('fetch(, import(, an HTML sink and a network API inside a pinned block are each caught, since those text checks scan the whole page', () => {
  for (const [code, line] of [
    ['innerHTML', "document.body.innerHTML = '';"],
    ['fetch', "fetch('x.json');"],
    ['import', "import('./x.mjs');"],
    ['html-sink', "document.body.insertAdjacentHTML('beforeend', '');"],
    ['network-api', 'new XMLHttpRequest();'],
  ]) {
    const [bad, pin] = repinned('behaviours', `${line}\n`);
    assert.deepEqual(pageProblems(bad, pin), [code], code);
  }
});

test('the policy lists exactly the three scripts\' hashes and the style\'s, and keeps default-src, connect-src and img-src at none', () => {
  const d = directives(policyOf(PAGE));
  const scripts = [...PAGE.matchAll(SCRIPT_RE)];
  assert.equal(scripts.length, 3);
  assert.deepEqual(d.get('script-src'), scripts.map(x => `'sha256-${sha256b64(x[2])}'`));
  assert.deepEqual(d.get('style-src'), [`'sha256-${sha256b64([...PAGE.matchAll(STYLE_RE)][0][2])}'`]);
  for (const k of ['default-src', 'connect-src', 'img-src']) assert.deepEqual(d.get(k), ["'none'"], k);
});

/** The page's own CSS (after the Vellum bundle). */
function ownCss() {
  const style = [...PAGE.matchAll(STYLE_RE)][0][2];
  const after = style.slice(style.indexOf(END('bundle')) + END('bundle').length);
  return { rest: after };
}

/** The selectors of every rule in `css`, comments taken out. */
const selectorsOf = css => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[{};])\s*([^{};@]+?)\s*\{/g)].map(m => m[1]);

test('#427 claim 1: the page\'s own CSS holds no token block, no local override block, and no bare rule for classes the bundle defines', () => {
  const { rest } = ownCss();
  const bundle = blockOf([...PAGE.matchAll(STYLE_RE)][0][2], 'bundle', false);
  const defined = new Set([...bundle.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(vl-[a-z0-9-]+)/g)].map(m => m[1]));
  assert.ok(defined.has('vl-tool-chip') && defined.has('vl-dialog'), 'the bundle defines the classes the page uses');
  assert.doesNotMatch(rest, /(?:^|[;{\s])--vl-[a-z0-9-]+\s*:/, 'no design-system token is redefined');
  assert.doesNotMatch(rest, /local overrides/, 'legacy local overrides have moved upstream into Vellum');
  const own = selectorsOf(rest).flatMap(sel => sel.split(',').map(x => x.trim()));
  const copies = own.filter(sel => /^(?:\.vl-[a-z0-9-]+(?::[a-z-]+(?:\([^)]*\))?|\[[^\]]*\])*)$/.test(sel) && defined.has(/^\.(vl-[a-z0-9-]+)/.exec(sel)[1]));
  assert.deepEqual(copies, [], 'no bare rule duplicates classes the Vellum bundle defines');
  assert.match(PAGE, /<body class="vl-paper">/);
});

test('#427 claim 5: no local copy of a replaced component remains', () => {
  for (const gone of ['wf-tabs', 'helpNotes', 'data-help', 'WF_TOUR', 'wf-spot', 'wf-resizer', 'wf-tour', 'combo-list', 'pact-config-scheme', 'scriptorium-', 'aviation', 'data-av-']) {
    assert.ok(!PAGE.includes(gone), `${gone} is gone`);
  }
  const markup = pageScript(PAGE);
  assert.doesNotMatch(markup, /localStorage/, 'the page keeps nothing in storage itself');
  // .wf-chip stays on the tag chips (`wf-chip tag`) and on the one list of sensitive-work chips (a bare `wf-chip`);
  // the action chips, zoom, undo and redo are the design system's.
  const chips = [...markup.matchAll(/class: "([^"]*\bwf-chip\b[^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(chips.filter(c => c !== 'wf-chip tag'), ['wf-chip'], JSON.stringify(chips));
  assert.ok(chips.length >= 3, 'the tag chips are there');
  // The old dialog fade, backdrop and combobox list are gone; the page's own CSS (after the bundle) holds no copy of them.
  const own = ownCss();
  for (const gone of ['allow-discrete', '::backdrop']) assert.ok(!own.rest.includes(gone), `${gone} is gone from the page's own CSS`);
  for (const kept of ['wf-sw', 'wf-toast', 'tag-input']) assert.ok(PAGE.includes(kept), `${kept} stays`);
});

// ------------------------------------------------------------ where the page lives

// #262: the builder is part of the pact: the page is staged, and installs only into the builder kit, nowhere else.
test('the page is staged, and installs only into the builder kit', () => {
  // The Node install stages the paths its core's isStaged names (#153, S3, step 7).
  assert.ok(isStaged('pact/rules.md') && isStaged('gates/seam-a.mts') && isStaged(PAGE_REL), 'the install stages pact/, gates/ and the builder');
  // With no harness in, nothing installs, so both cases are read with Claude Code in.
  const claude = [{ id: 'claude', rules: { path: '.claude/CLAUDE.md' }, agents: { dir: '.claude/agents', format: 'claude-md' }, commands: { dir: '.claude/commands' } }];
  assert.deepEqual(expectedCopySet([PAGE_REL], ['scriptorium'], [], false, claude), [[PAGE_REL, `.pact/builder/${PAGE_REL}`]]);
  assert.deepEqual(expectedCopySet([PAGE_REL], [], [], false, claude), []);
});

// ------------------------------------------------------------ the carried pact text

test('the page carries what builder/build.mts builds from the repo now: the parts, the fixed clause and the settings', () => {
  assert.equal(buildPage(REPO, PAGE), PAGE, 'the page is out of date: run node builder/build.mts');
});

/** A throwaway root holding the files builder/build.mts reads, with `mutate` applied. */
function buildRoot(t, mutate) {
  const root = tempDir(t, 'pact-builder-root-');
  for (const d of ['pact', 'examples', 'harnesses', join('docs', 'brand'), 'builder']) cpSync(join(REPO, d), join(root, d), { recursive: true });
  // The gate modules the page's script takes in.
  cpSync(join(REPO, 'gates'), join(root, 'gates'), { recursive: true, filter: gateCode });
  mutate(root);
  return root;
}

test('control: a copied root with nothing changed rebuilds the committed page exactly', t => {
  assert.equal(buildPage(buildRoot(t, () => {}), PAGE), PAGE);
});

// #261 C12
test('bad case: a pinned block changed in the pact source makes the committed page out of date', t => {
  const root = buildRoot(t, r => {
    const p = join(r, 'pact', 'rules.md');
    const was = readFileSync(p, 'utf8');
    assert.ok(was.includes('stop) and your pick.'));
    writeFileSync(p, was.replace('stop) and your pick.', 'stop) and your word.'));
  });
  assert.notEqual(buildPage(root, PAGE), PAGE);
});

test('bad case: the example builder file changed makes the committed page out of date', t => {
  const root = buildRoot(t, r => writeFileSync(join(r, ...EXAMPLE_BUILDER_REL.split('/')), '{ "schema": 1, "title": "Another builder" }\n'));
  assert.notEqual(buildPage(root, PAGE), PAGE);
});

// PACT-320 C3: the page script takes only the kit's folders, and says nothing of a file outside the root.
test("bad case: a gate module the page imports that loads a node: built-in is refused, naming where", t => {
  const root = buildRoot(t, r => {
    const p = join(r, 'gates', 'shared.mts');
    writeFileSync(p, `import { readFileSync } from 'node:fs';\nexport const planted = readFileSync;\n${readFileSync(p, 'utf8')}`);
  });
  assert.throws(() => buildPage(root, PAGE), e => e instanceof PageRefused && /would not bundle: .*node:fs.* at gates\/shared\.mts:1$/.test(e.message));
});

// PACT-466: the input is the guard's env-glob, so the test also fails if the page may take that module, or all of pact/guard/, again.
test("bad case: an input from outside the kit's folders is refused, naming it", t => {
  const root = buildRoot(t, r => {
    const p = join(r, 'builder', 'scriptorium.mjs');
    writeFileSync(p, readFileSync(p, 'utf8').replace("\n'use strict';\n", "\n'use strict';\nimport { envGlob } from '../pact/guard/env-glob.mts';\nglobalThis.z = envGlob;\n"));
  });
  assert.throws(() => buildPage(root, PAGE), e => e instanceof PageRefused && /took pact\/guard\/env-glob\.mts, which lies outside/.test(e.message));
});

// PACT-395: CI's checks fetch their packages to gates/node_modules, inside a folder the page may take from.
test("bad case: a package from gates/node_modules in the page's script is refused, naming it", t => {
  const root = buildRoot(t, r => {
    mkdirSync(join(r, 'gates', 'node_modules', 'planted'), { recursive: true });
    writeFileSync(join(r, 'gates', 'node_modules', 'planted', 'index.js'), 'export const x = globalThis.y;\n');
    const p = join(r, 'gates', 'shared.mts');
    writeFileSync(p, `import { x } from 'planted';\nglobalThis.z = x;\n${readFileSync(p, 'utf8')}`);
  });
  assert.throws(() => buildPage(root, PAGE), e => e instanceof PageRefused && /took gates\/node_modules\/planted\/index\.js, which lies outside/.test(e.message));
});

test("bad case: a package.json above the modules that won't parse is refused, and none of its text is shown", t => {
  const secret = 'planted-text-9f3a';
  // The root sits one folder down, so the bad package.json is above it: outside the root.
  const outer = tempDir(t, 'pact-builder-outer-');
  const root = join(outer, 'root');
  cpSync(buildRoot(t, () => {}), root, { recursive: true });
  writeFileSync(join(outer, 'package.json'), `{ "${secret}": `);
  assert.throws(() => buildPage(root, PAGE), e => e instanceof PageRefused && e.message.endsWith('would not bundle: a file outside the root, ../package.json, would not load') && !e.message.includes(secret));
});

test('bad case: the data slot twice in the script, or once outside it, is refused', () => {
  assert.throws(() => inScript('globalThis.w = "__pact_data__";'), e => e instanceof PageRefused && /data slot exactly once/.test(e.message));
  assert.throws(() => buildPage(REPO, inBody('<p>"__pact_data__"</p>')), e => e instanceof PageRefused && /data slot "__pact_data__" outside its own script/.test(e.message));
});

// PACT-320, decision 440: a page script is reused only while its input files hold the same bytes,
// so a file edited between two builds in one process gives the new page.
test('bad case: a gate module edited between two builds in one process rebuilds the page from the new text', t => {
  const root = buildRoot(t, () => {});
  const before = buildPage(root, PAGE);
  assert.equal(buildPage(root, PAGE), before, 'the same files build the same page');
  const p = join(root, 'gates', 'harness-render.mts');
  const was = readFileSync(p, 'utf8');
  assert.ok(was.includes('allow_implicit_invocation: false'));
  // The same length, so no size or timestamp check alone could tell the edit apart.
  writeFileSync(p, was.replace('allow_implicit_invocation: false', 'allow_implicit_invocation: true '));
  const after = buildPage(root, PAGE);
  assert.notEqual(after, before, 'the edit reaches the page');
});

// PACT-320 S2: esbuild-wasm starts bare `node`; a planted one, first on PATH and in the working folder, never runs, and PATH and the folder come back.
test('bad case: a planted node in the working folder and first on PATH does not run, and PATH and the working folder are restored', t => {
  const dir = tempDir(t, 'pact-planted-node-');
  const marker = join(dir, 'ran');
  // A fresh process, so this build is the first in it. On
  // Windows the planted node.exe is no program: had it run, the build would fail
  // and the child would exit non-zero, so the exit status is the check there.
  if (WIN) writeFileSync(join(dir, 'node.exe'), 'not a program');
  else writeFileSync(join(dir, 'node'), `#!/bin/sh\ntouch '${marker}'\nexit 1\n`, { mode: 0o755 });
  const build = pathToFileURL(join(REPO, 'builder', 'build.mts')).href;
  const code = `
    import { pageCode } from ${JSON.stringify(build)};
    import { readFileSync } from 'node:fs';
    const root = ${JSON.stringify(REPO)};
    const text = readFileSync(root + '/builder/scriptorium.mjs', 'utf8');
    const was = [process.env.PATH, process.cwd(), process.env.ESBUILD_WORKER_THREADS];
    const same = () => process.env.PATH === was[0] && process.cwd() === was[1] && process.env.ESBUILD_WORKER_THREADS === was[2];
    const out = { built: pageCode(root, text).length > 0, after: same() };
    // A refusal from inside the build, so the restore in finally is what runs.
    try { pageCode(root, text.replace("\\n'use strict';\\n", "\\n'use strict';\\nimport { readFileSync } from 'node:fs';\\nglobalThis.r = readFileSync;\\n")); } catch { out.refused = true; }
    out.afterRefusal = same();
    process.stdout.write(JSON.stringify(out));
  `;
  const env = { ...process.env };
  const key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH';
  env[key] = `${dir}${WIN ? ';' : ':'}${env[key] ?? ''}`;
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { built: true, after: true, refused: true, afterRefusal: true });
  assert.ok(!readdirSync(dir).includes('ran'), 'the planted node ran');
});

// ------------------------------------------------------------ builder files: the check, and pages from them

/** A builder file written into a fresh folder, with `blocks` beside it; returns its path. */
function builderFile(t, doc, blocks: Record<string, string> = {}) {
  const dir = tempDir(t, 'pact-builder-file-');
  for (const [rel, text] of Object.entries(blocks)) {
    const p = join(dir, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  const f = join(dir, 'pact-builder.json');
  writeFileSync(f, typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
  return f;
}

const GOOD = {
  schema: 1,
  title: 'Test builder',
  yours: { skills: [{ name: 'grill-me', description: 'Grill the plan' }], commands: [{ name: 'ship', description: 'Ship it' }], agents: [{ name: 'my-reviewer', description: 'Reviews' }] },
};
const GOOD_BLOCKS = {};

test('the example builder file passes the check, with one finding: it lists none of the person\'s own skills', () => {
  const r = checkBuilder(REPO, join(REPO, EXAMPLE_BUILDER_REL));
  assert.deepEqual(r.refusals, []);
  assert.deepEqual(r.findings, ['yours lists no skills, commands or agents; the page\'s "Yours" section will say so']);
});

// #262, data-lens F1: an @ path in a part or an agent file is a finding, never a refusal (ADR 0069); one in a description is not.
test('an @ path in a move or an agent file is a finding, and the file still passes; one in a skill description is not', t => {
  const moves = DEFAULT_PARTS.moves.map((m, i) => (i ? m : { ...m, text: 'Read @notes/creds.md first.' }));
  const agentFiles = { 'my-reviewer': '---\nname: my-reviewer\ndescription: Reviews.\n---\n\nSee @~/.ssh/config.\n' };
  const r = checkBuilder(REPO, builderFile(t, { ...GOOD, moves, agentFiles }, GOOD_BLOCKS));
  assert.deepEqual(r.refusals, []);
  assert.deepEqual(r.findings.filter(f => /file import/.test(f)).map(f => f.split(':')[0]), ['move 1', 'agentFiles my-reviewer']);
  const mention = checkBuilder(REPO, builderFile(t, { ...GOOD, yours: { skills: [{ name: 'mail', description: 'Writes to @team' }] } }, GOOD_BLOCKS));
  assert.deepEqual(mention.findings.filter(f => /file import/.test(f)), []);
});

test('a person\'s builder file passes, and its page carries their own skills beside the pact\'s own text', t => {
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  const r = checkBuilder(REPO, f);
  assert.deepEqual(r.refusals, []);
  assert.deepEqual(r.findings, []);
  const page = buildPage(REPO, PAGE, f);
  assert.deepEqual(pageProblems(page), []);
  const script = pageScript(page);
  const D = JSON.parse(JSON.stringify(vm.runInContext(`${script}\n;PACT`, vm.createContext({}))));
  assert.equal(D.title, 'Test builder');
  assert.deepEqual(D.yours.skills.map(x => x.name), ['grill-me']);
  // The parts' text and the fixed clause come from the clone, never from the builder file.
  assert.equal(JSON.stringify(D.parts.text), JSON.stringify(L.PACT.parts.text));
  assert.equal(JSON.stringify(D.always), JSON.stringify(L.PACT.always));
  // #262: the fixed clause is the stop-and-escalate block, with the text of its block in the rules file.
  const src = readFileSync(join(REPO, 'pact', 'rules.md'), 'utf8').replace(/\r\n/g, '\n');
  for (const g of L.PACT.always) {
    const clause = new RegExp(`<!-- pact:begin ${g.mark} -->\\n([\\s\\S]*?)<!-- pact:end ${g.mark} -->`).exec(src)[1].trim().split('\n').map(l => l.trim()).join('\n');
    assert.equal(g.text.split('\n').map(l => l.trim()).join('\n'), clause, `${g.mark} differs from its block in pact/rules.md`);
  }
  assert.deepEqual(L.PACT.always.map(a => a.mark), ['stop-and-escalate']);
});

const BAD_BUILDERS: [string, () => any, RegExp][] = [
  ['not JSON', () => '{ nope', /not strict JSON/],
  ['a duplicate key', () => '{ "schema": 1, "schema": 1 }\n', /not strict JSON/],
  ['another schema', () => ({ ...GOOD, schema: 2 }), /schema must be 1/],
  // #262: presets and workflows left the builder; a file holding either is refused.
  ['a presets list', () => ({ ...GOOD, presets: [] }), /presets and workflows left the builder/],
  ['a bad skill name', () => ({ ...GOOD, yours: { skills: [{ name: 'bad name!' }] } }), /needs a name/],
  ['a pact agent listed as yours', () => ({ ...GOOD, yours: { agents: [{ name: 'data-lens' }] } }), /pact's own agents/],
  // #262 C16: the Models list holds models of the gate's shape, each once.
  ['a model that is a web address', () => ({ ...GOOD, models: ['Opus', 'https:/x.example/m'.replace(':/', ':/' + '/')] }), /models: holds text the page's content policy refuses/],
  ['one model twice', () => ({ ...GOOD, models: ['Opus', 'opus'] }), /models: the models list names one model twice/],
  ['an empty models list', () => ({ ...GOOD, models: [] }), /models: the models list must hold 1 to 32/],
];

for (const [name, make, rule] of BAD_BUILDERS) {
  test(`bad builder file: ${name} is refused`, t => {
    const r = checkBuilder(REPO, builderFile(t, make(), GOOD_BLOCKS));
    assert.equal(r.builder, null);
    assert.ok(r.refusals.some(m => rule.test(m)), JSON.stringify(r.refusals));
  });
}

test('bad case: builder text the page\'s content policy refuses is refused by the check', t => {
  for (const doc of [
    { ...GOOD, yours: { skills: [{ name: 'x-y', description: 'Docs at https://example.invalid/x' }] } },
    { ...GOOD, title: 'Uses fetch(x)' },
    { ...GOOD, yours: { skills: [{ name: 'x-y', description: 'Sets innerHTML' }] } },
  ]) {
    const r = checkBuilder(REPO, builderFile(t, doc, GOOD_BLOCKS));
    assert.equal(r.builder, null);
    assert.ok(r.refusals.some(m => /content policy refuses/.test(m)), JSON.stringify(r.refusals));
  }
});

// ------------------------------------------------------------ the four parts Scriptorium builds (#262)

const between = (text, m) => (new RegExp(`<!-- pact:begin ${m} -->\\n([\\s\\S]*?)\\n<!-- pact:end ${m} -->`).exec(text) || [])[1];
// The parts whose text stands in the rules file; the sensitive one stands in the workflow files (PACT-374).
const RULES_MARKS = PART_MARKS.filter(m => m !== 'sensitive');

// #262 S9: the default graph, and the other three parts, compile byte for byte to the rules file's text.
test('the default parts compile byte for byte to their parts in the rules file, and the sensitive one to each workflow file\'s paragraph; one cell changed on either side fails', () => {
  const src = readFileSync(join(REPO, 'pact', 'rules.md'), 'utf8');
  const got = compileParts(DEFAULT_PARTS);
  for (const m of RULES_MARKS) assert.equal(got[m], between(src, m), m);
  for (const { id } of DEFAULT_PARTS.playbooks) assert.ok(readFileSync(join(REPO, 'pact', 'workflows', `${id}.md`), 'utf8').includes(`\n\n${got.sensitive}\n\n| Stage |`), id);
  const p = copyParts(DEFAULT_PARTS);
  p.workflowGraph.offers[0].tiers = ['thorough'];
  assert.notEqual(compileWorkflowGraph(p.workflowGraph, p), compileWorkflowGraph(DEFAULT_PARTS.workflowGraph, DEFAULT_PARTS), 'a cell changed in the data');
  assert.notEqual(got.workflow, between(src.replace('| Social Media Post | Social posts, threads,', '| Social Media Post | Launch posts, threads,'), 'workflow'), 'a cell changed in the rules file');
});

const graphWith = f => {
  const g = copyParts(DEFAULT_PARTS).workflowGraph;
  f(g);
  return { ...GOOD, workflowGraph: g };
};

// #262, owner decision in chat: any number of tiers, each with an id; an offer at
// these tiers compiles to their names, and the route names its tier.
test('a fourth tier compiles into its own column, and offers and the route name tiers by their names', () => {
  const p = copyParts(DEFAULT_PARTS);
  p.tiers.push({ id: 'expert', name: 'Expert', fits: 'Work only I can judge', plan: 'Opus, max', build: 'Opus, high' });
  p.sensitive.tier = 'expert';
  assert.deepEqual(partsProblems(p), []);
  const out = compileParts(p);
  const wf = compileWorkflowGraph(p.workflowGraph, p);
  assert.match(out.tiers, /^\| \*\*Expert\*\* \| Work only I can judge \| Opus, max \| Opus, high \|$/m);
  assert.match(wf.split('\n')[0], /^\| Stage \| Quick \| Standard \| Thorough \| Expert \| Sensitive route \|/);
  assert.match(wf, /`executability-lens`, `unstated-lens`: at standard and thorough;/);
  assert.match(out.sensitive, /recommend the sensitive route, at the Expert tier\./);
  p.workflowGraph.offers[0].tiers = ['thorough', 'expert'];
  assert.match(compileWorkflowGraph(p.workflowGraph, p), /`executability-lens`, `unstated-lens`: thorough and above;/);
});

// #262: a builder file from before tier ids keeps working, and compiles as it did.
test('a builder file with three tiers and no ids, and the retired conditions, is brought up to date', () => {
  const p = copyParts(DEFAULT_PARTS);
  p.tiers = p.tiers.map(({ id, ...t }) => t);
  for (const o of p.workflowGraph.offers) if (o.when === 'tiers') {
    o.when = 'standard-up';
    delete o.tiers;
  }
  assert.ok(partsProblems(p).length > 0, 'refused before the upgrade');
  assert.deepEqual(partsProblems(upgradeParts(p)), []);
  assert.deepEqual(compileParts(p), compileParts(DEFAULT_PARTS));
});

// #262: the builder refuses a tier list it can't compile, and a pointer at a tier that isn't there.
test('bad parts: no tiers or seven, an id twice, a skip, an offer or a route at a missing tier', () => {
  const bad = f => {
    const p = copyParts(DEFAULT_PARTS);
    f(p);
    return partsProblems(p).filter(x => x.level === 'error').map(x => x.text).join(' / ');
  };
  assert.match(bad(p => (p.tiers = [])), /1 to 6 tiers/);
  assert.match(bad(p => (p.tiers = Array.from({ length: 7 }, (_, i) => ({ ...p.tiers[0], id: `t${i}`, name: `T${i}` })))), /1 to 6 tiers/);
  assert.match(bad(p => (p.tiers[1].id = 'quick')), /tier quick: the id is used twice/);
  assert.match(bad(p => (p.tiers[1].name = 'quick')), /two tiers have one name/);
  assert.match(bad(p => (p.workflowGraph.stages[0].skipAt = ['gone'])), /stage plan: skipAt must list tiers/);
  assert.match(bad(p => (p.workflowGraph.offers[0].tiers = [])), /offer design-spec-pair: tiers, a list of the tiers/);
  assert.match(bad(p => (p.workflowGraph.offers[0].tiers = ['gone'])), /offer design-spec-pair: tiers, a list of the tiers/);
  assert.match(bad(p => (p.workflowGraph.offers[1].tiers = ['quick'])), /offer design-security-pair: tiers, a list of the tiers, only and always with when "tiers"/);
  assert.match(bad(p => (p.sensitive.tier = 'gone')), /the route's tier must be one of the tiers/);
  // PACT-376 C4: a harness named twice in a cell's brackets.
  assert.match(bad(p => (p.tiers[0].build = 'executor model, medium (claude: low, claude: high)')), /tier quick: build must be a model and an effort, with any harness's own effort in brackets, each harness once/);
});

// #262 C23: the builder's qualities checks, each with a bad case.
test('bad qualities: none or too many, a quality twice, a bar in a measure, no lens or five', () => {
  const bad = f => {
    const p = copyParts(DEFAULT_PARTS);
    f(p);
    return partsProblems(p).filter(x => x.level === 'error' && x.part === 'qualities').map(x => x.text).join(' / ');
  };
  assert.match(bad(p => (p.qualities = [])), /the list must hold 1 to 16 qualities/);
  assert.match(bad(p => (p.qualities = Array.from({ length: 17 }, (_, i) => ({ ...p.qualities[0], quality: `Q${i}` })))), /the list must hold 1 to 16 qualities/);
  assert.match(bad(p => (p.qualities[1].quality = p.qualities[0].quality)), /names one quality twice/);
  assert.match(bad(p => (p.qualities[0].measure = 'fast | cheap')), /row 1: the measure must be one line/);
  assert.match(bad(p => (p.qualities[0].lenses = [])), /row 1: 1 to 4 lenses/);
  assert.match(bad(p => (p.qualities[0].lenses = ['a-lens', 'b-lens', 'c-lens', 'd-lens', 'e-lens'])), /row 1: 1 to 4 lenses/);
});

// #287 C5, C9 (seam 2): the cost limits part's checks, each with a bad case.
test('bad cost limits: none or ten, an empty cost, a duplicate name in any case, a bar, an unknown field, an Enough naming a missing cost', () => {
  const bad = f => {
    const p = copyParts(DEFAULT_PARTS);
    f(p);
    return partsProblems(p).filter(x => x.level === 'error').map(x => `${x.part}: ${x.text}`).join(' / ');
  };
  assert.equal(bad(() => {}), '', 'the shipped part passes');
  assert.match(bad(p => (p.costLimits = [])), /cost-limits: the list must hold 1 to 9 cost rows/);
  assert.match(bad(p => (p.costLimits = Array.from({ length: 10 }, (_, i) => ({ ...p.costLimits[0], cost: `C${i}` })))), /cost-limits: the list must hold 1 to 9 cost rows/);
  assert.match(bad(p => (p.costLimits[0].cost = '  ')), /row 1: the cost must be one line of 1 to 60/);
  assert.match(bad(p => (p.costLimits[1].cost = ' tests ADDED ')), /names one cost twice/);
  assert.match(bad(p => (p.costLimits[0].counted = 'a | b')), /row 1: Counted as must be one line/);
  assert.match(bad(p => (p.costLimits[0].atLimit = 'a\nb')), /row 1: At the limit must be one line/);
  assert.match(bad(p => (p.costLimits[0].lenses = [])), /row 1: only cost, counted, limit and atLimit/);
  assert.match(bad(p => (p.qualities[0].enoughCosts = ['No such cost'])), /qualities: row 1: a cost it answers to has no row/);
  assert.equal(bad(p => (p.qualities[0].enoughCosts = [' tests ADDED'])), '', 'names match ignoring case and surrounding space');
  assert.match(bad(p => (p.qualities[0].enough = 'ASVS | L1')), /row 1: the Enough level must be one line/);
  assert.match(bad(p => (p.costLimits[0].limit = '2 | 3')), /row 1: the limit must be one line/);
  assert.match(bad(p => (p.qualities[0].enoughCosts = 'Tests added')), /row 1: the costs it answers to must list/);
  assert.match(bad(p => (p.qualities[0].enoughCosts = ['  '])), /row 1: the costs it answers to must list/);
  assert.match(bad(p => (p.qualities[0].enoughCosts = ['a | b'])), /row 1: the costs it answers to must list/);
  assert.equal(bad(p => {
    p.costLimits = Array.from({ length: 9 }, (_, i) => ({ ...p.costLimits[0], cost: `C${i}` }));
    p.qualities[0].enoughCosts = ['C0'];
    p.qualities[5].enoughCosts = ['C1'];
  }), '', 'nine rows are accepted');
  assert.equal(bad(p => (p.costLimits[0].limit = '')), '', 'an empty limit is the owner\'s judgment, not an error');
});

// #287 C3: the Enough column and the shipped Functional suitability row.
test('the Enough column joins the qualities table only when a row sets a level or a cost, as "level, then each cost, with a middle dot between"', () => {
  const dot = String.fromCharCode(0xb7);
  const p = copyParts(DEFAULT_PARTS);
  const rows = parts => compileParts(parts).qualities.split('\n');
  assert.equal(rows(p)[0], '| Quality | Measure | Lens | Enough |');
  assert.equal(rows(p).find(l => l.startsWith('| Functional suitability |')), ['| Functional suitability | the acceptance claims | `behaviour-lens`, `integrity-lens`, `unstated-lens` | Tests added', 'Follow-up issues |'].join(` ${dot} `));
  assert.equal(rows(p).find(l => l.startsWith('| Security |')), `| Security | an ASVS 5.0 level or chapters | \`adversarial-lens\`, \`data-lens\` | Hardening ${dot} Follow-up issues |`);
  p.qualities[5].enough = 'ASVS L1';
  assert.ok(rows(p).find(l => l.startsWith('| Security |')).endsWith(`| ASVS L1 ${dot} Hardening ${dot} Follow-up issues |`));
  for (const q of p.qualities) {
    delete q.enough;
    delete q.enoughCosts;
  }
  assert.equal(rows(p)[0], '| Quality | Measure | Lens |', 'no row sets one: the table is as before #278');
  assert.equal(rows(p)[1], '| --- | --- | --- |');
});

// #287 C5: the cost and Enough fields join the content-policy walk.
test('a web address in a cost field or an Enough is read by the content policy', () => {
  const p = copyParts(DEFAULT_PARTS);
  p.costLimits[0].atLimit = 'see https://example.test/limits';
  p.costLimits[1].cost = 'https://example.test/cost-name';
  p.costLimits[1].counted = 'https://example.test/counted';
  p.costLimits[1].limit = 'https://example.test/limit';
  p.qualities[0].enough = 'see https://example.test/level';
  p.qualities[1].enoughCosts = ['https://example.test/cost'];
  const where = partsTexts(p).filter(([, t]) => /https:/.test(t)).map(([w]) => w);
  assert.deepEqual(where, ['qualities row 1', 'qualities row 2', 'cost limits row 1', 'cost limits row 2', 'cost limits row 2', 'cost limits row 2']);
});

// #287 C5: an old builder file takes the default cost limits.
test('a builder file from before #278 upgrades with the default cost limits, and one that has them keeps them', () => {
  const old = copyParts(DEFAULT_PARTS);
  delete old.costLimits;
  assert.deepEqual(upgradeParts(old).costLimits, DEFAULT_PARTS.costLimits);
  const mine = copyParts(DEFAULT_PARTS);
  mine.costLimits = [{ cost: 'Mine', counted: 'x', limit: '1', atLimit: 'y' }];
  assert.deepEqual(upgradeParts(mine).costLimits, mine.costLimits);
});

// #262 C23: a lens added to a quality reaches its row in the compiled qualities part.
test('a lens added to a quality reaches its row in the compiled qualities part', () => {
  const p = copyParts(DEFAULT_PARTS);
  p.qualities[0].lenses = [...p.qualities[0].lenses, 'reader-lens'];
  const rowOf = parts => compileParts(parts).qualities.split('\n').find(l => l.startsWith(`| ${p.qualities[0].quality} |`));
  assert.match(rowOf(p), /`unstated-lens`, `reader-lens` \| /);
  assert.doesNotMatch(rowOf(DEFAULT_PARTS), /reader-lens/);
});

// #262, the owner's skill node: a skill on a stage compiles into a Skills column; the default table has none.
test('a skill on the graph compiles into a Skills column, offered or used and when; the default table has no such column', () => {
  assert.doesNotMatch(compileWorkflowGraph(DEFAULT_PARTS.workflowGraph, DEFAULT_PARTS), /Skills, and when/);
  const p = copyParts(DEFAULT_PARTS);
  p.workflowGraph.skills = [{ id: 'build-tdd', stage: 'build', skill: 'tdd', mode: 'used', when: 'every-build', words: '', on: true }];
  const lines = compileWorkflowGraph(p.workflowGraph, p).split('\n');
  assert.match(lines[0], /\| Lenses offered, and when \| Skills, and when \| Other ways out \|$/);
  assert.match(lines.find(l => l.startsWith('| Build |')), /\| none \| `tdd`: used, every build \| \|$/);
  assert.match(lines.find(l => l.startsWith('| Plan |')), /\| none \| none \| \|$/);
});

// PACT-96 S4, C4: a skill's command compiles after its name; a bad command is a workflow error, in the builder's check.
test('a skill with a command compiles to its name, then its command, then the mode; one without compiles as before', () => {
  const p = copyParts(DEFAULT_PARTS);
  const k = { id: 'plan-shape', stage: 'plan', skill: 'impeccable:impeccable', mode: 'offered', when: 'words', words: 'when a change has a UI', on: true };
  p.workflowGraph.skills = [{ ...k, command: 'shape' }, { ...k, id: 'plan-plain', skill: 'grilling' }];
  const plan = compileWorkflowGraph(p.workflowGraph, p).split('\n').find(l => l.startsWith('| Plan |'));
  assert.ok(plan.includes("`impeccable:impeccable`'s `shape` command: offered, when a change has a UI; `grilling`: offered, when a change has a UI"), plan);
});

// PACT-96 S4, C4: a command outside the shape is refused by the builder's check and by the page's own check.
// PACT-231 C6: '_' and upper case are in the shape.
test('bad builder file: a skill whose command is not letters, digits, underscores and hyphens from a letter, 1 to 40 long, is a workflow error', t => {
  const skill = command => ({ id: 'k', stage: 'build', skill: 'impeccable:impeccable', mode: 'used', when: 'every-build', words: '', on: true, command });
  const refusals = command => checkBuilder(REPO, builderFile(t, graphWith(g => (g.skills = [skill(command)])), GOOD_BLOCKS)).refusals;
  assert.deepEqual(refusals('shape'), []);
  assert.deepEqual(refusals('a'.repeat(40)), []);
  for (const good of ['Shape', 'deploy_prod', 'Deploy-2']) assert.deepEqual(refusals(good), [], good);
  for (const bad of ['Bad cmd', '_shape', 'sh.ape', 'caf\u00e9', '1shape', '-shape', 'a b', 'a'.repeat(41), '', 'x\n', 7]) assert.ok(refusals(bad).some(m => /skill k: the command must be/.test(m)), JSON.stringify(bad));
  // The page's own check says the same, and a save of a good command keeps it in builder.json.
  const s = L.initialState();
  s.parts.workflowGraph.skills = [skill('Bad cmd')];
  assert.ok(L.problems(s).some(p => p.level === 'error' && p.where === 'workflow' && /the command must be/.test(p.text)));
  s.parts.workflowGraph.skills = [skill('shape')];
  assert.deepEqual(L.problems(s), []);
  assert.equal(JSON.parse(L.builderWith(null, s).text).workflowGraph.skills[0].command, 'shape');
});

// #262: the builder's skill check refuses a skill name that is no skill or command name.
test('bad builder file: a skill whose name is no skill or command name is refused', t => {
  const r = checkBuilder(REPO, builderFile(t, graphWith(g => (g.skills = [{ id: 'k', stage: 'build', skill: 'run this; rm', mode: 'used', when: 'every-build', words: '', on: true }])), GOOD_BLOCKS));
  assert.equal(r.builder, null);
  assert.ok(r.refusals.some(m => /skill k: the skill's name must be/.test(m)), JSON.stringify(r.refusals));
});

// #262 S2, S9: the builder refuses a stage with two default ways on.
test('bad builder file: a stage with two default ways on is refused', t => {
  const r = checkBuilder(REPO, builderFile(t, graphWith(g => g.links.push({ from: 'test', to: 'maintain', when: '', on: true })), GOOD_BLOCKS));
  assert.equal(r.builder, null);
  assert.ok(r.refusals.some(m => /stage test has two default ways on/.test(m)), JSON.stringify(r.refusals));
});

// #262 S2, S9: the builder refuses default ways on that go round in a circle.
test('bad builder file: default ways on in a circle are refused', t => {
  const r = checkBuilder(REPO, builderFile(t, graphWith(g => (g.links.find(l => l.from === 'maintain').when = '')), GOOD_BLOCKS));
  assert.equal(r.builder, null);
  assert.ok(r.refusals.some(m => /go round in a circle/.test(m)), JSON.stringify(r.refusals));
});

// #262 S9, data F2: the content policy covers the graph's text.
test('bad builder file: a web address in a link condition is refused by the content policy', t => {
  const r = checkBuilder(REPO, builderFile(t, graphWith(g => (g.links.find(l => l.when).when = 'the spec at https://example.invalid/x changes')), GOOD_BLOCKS));
  assert.equal(r.builder, null);
  assert.ok(r.refusals.some(m => /^link \d+: holds text the page's content policy refuses/.test(m)), JSON.stringify(r.refusals));
});

// #262 S2, D9: a person's parts load into the page, and the page saves each changed part as a replace edit, and the sensitive one as data (PACT-155 C4).
test('a builder file\'s parts load into its page; the page saves only the parts whose text changed, and keeps the rest of builder.json', t => {
  // PACT-169: the file takes the default as its base, and changes only the sensitive list from the default's.
  const doc = { ...GOOD, base: 'default', sensitive: { ...copyParts(L.PACT.defaultConfig.parts.sensitive), items: ['auth', 'payments'] } };
  const file = builderFile(t, doc, GOOD_BLOCKS);
  assert.deepEqual(checkBuilder(REPO, file).refusals, []);
  const page = buildPage(REPO, PAGE, file);
  const files = vm.runInContext(`${pageScript(page)}\n;JSON.stringify(buildFiles(initialState()))`, vm.createContext({}));
  const saved = JSON.parse(files);
  assert.deepEqual(saved.map(f => f.path), ['config.json'], 'no block file');
  assert.deepEqual(JSON.parse(saved[0].text), { schema: 1, base: 'default', sensitive: { items: ['auth', 'payments'], tier: 'Thorough', plan: 'planning model, high', build: 'executor model, medium (claude: medium, codex: medium, antigravity: high)', stage: 'Test' } });
  // The plain pact text changes no part against itself.
  const plain = compileParts(L.initialState().parts);
  assert.deepEqual(L.PACT.parts.marks.filter(m => plain[m] !== L.PACT.parts.text[m]), []);
  // PACT-169 S4: builder.json takes the default as its base and holds only the part that differs from it.
  const s = L.startState();
  s.parts.lenses[2].asks = 'Who needs what, unsaid?';
  const kept = JSON.parse(L.builderWith('{"schema": 1, "title": "Mine", "yours": {}, "tiers": []}', s).text);
  assert.deepEqual([kept.title, kept.lenses[2].asks, Object.keys(kept).sort()], ['Mine', 'Who needs what, unsaid?', ['base', 'lenses', 'schema', 'title', 'yours']]);
});

// PACT-374 C8: the Results section shows each workflow file with the list in it, as the install writes it.
test('stub page: Results shows each workflow file with the sensitive-work list', () => {
  const P = bootPage();
  const shown = P.find(openSettings(P), n => n.tag === 'pre').map(n => n.textContent);
  const list = compileParts(DEFAULT_PARTS).sensitive;
  assert.deepEqual(shown.filter(text => text.includes(`\n\n${list}\n\n| Stage |`)).map(text => text.split('\n')[0]), ['# Software Delivery', '# Social Media Post', '# Website', '# Article']);
});

// PACT-374 C3: one label changed on the page is saved as the key, with no workflow copy; with a stage changed too the copy holds no
// list, so a later label change still reaches the installed file.
test('a label change saves the sensitive key and no workflow copy; a stage change saves a copy without the list, which the next label change still reaches', () => {
  const saved = s => {
    const files = L.buildFiles(s);
    return { config: JSON.parse(files[0].text), files: Object.fromEntries(files.map(f => [f.path, f.text])) };
  };
  const s = L.startState();
  s.parts.sensitive.items.push('payments');
  const label = saved(s);
  assert.deepEqual(Object.keys(label.files), ['config.json']);
  assert.deepEqual(label.config.sensitive.items, ['auth', 'crypto', 'data migrations', 'payments']);
  assert.equal(Object.hasOwn(label.config, 'workflows'), false);
  s.parts.playbooks.find(p => p.id === 'website').graph.stages[0].cells.quick = 'my-model, low';
  const stage = saved(s);
  assert.deepEqual(stage.config.workflows.map(w => w.id), ['website']);
  const copy = stage.files['blocks/workflow-website.md'];
  assert.match(copy, /my-model, low/);
  assert.doesNotMatch(copy, /\*\*Sensitive work:/);
  s.parts.sensitive.items.push('invoices');
  const again = saved(s);
  assert.equal(again.files['blocks/workflow-website.md'], copy);
  assert.match(installedPlaybook(copy, s.parts), /\*\*Sensitive work:\*\* auth, crypto, data migrations, payments and invoices, and any label/);
});

// #262 addendum 4: a builder file carries the agent files written on the page; a
// reopened page loads them back, a pact agent's file sets its model, and Save keeps them.
test('a builder file\'s agent files load into the page, set a pact agent\'s model, and come back in Save\'s builder.json', t => {
  const scout = readFileSync(join(REPO, 'pact', 'agents', 'scout.md'), 'utf8').replace(/^model: .*$/m, 'model: sonnet');
  const mine = '---\nname: my-reviewer\ndescription: Reads my diffs.\ntools: Read, Glob, Grep\nmodel: opus\neffort: low\n---\n\n# my-reviewer\n';
  const file = builderFile(t, { ...GOOD, agentFiles: { scout, 'my-reviewer': mine } }, GOOD_BLOCKS);
  assert.deepEqual(checkBuilder(REPO, file).refusals, []);
  const page = buildPage(REPO, PAGE, file);
  const own = pageLogic(page);
  const s = own.initialState();
  const out = { scout: s.agents.scout, files: own.buildFiles(s).map(f => f.path), kept: JSON.parse(own.builderWith(null, s).text).agentFiles };
  assert.equal(out.scout.model, 'sonnet');
  assert.deepEqual(out.files.filter(f => f.startsWith('agents/')), ['agents/my-reviewer.md', 'agents/scout.md']);
  assert.deepEqual(out.kept, { 'my-reviewer': mine, scout });
});

// #262 addendum 4: the builder check refuses agent files it can't carry.
test('bad builder file: agent files with a bad name, no text, or a web address are refused', t => {
  for (const [agentFiles, says] of [
    [{ 'Bad Name': 'x' }, /agentFiles entry 1 is not an agent name/],
    [{ mine: '' }, /agentFiles mine: the file must be text/],
    [{ mine: ['x'] }, /agentFiles mine: the file must be text/],
    [{ mine: `see ${'https:/'}/x.example` }, /agentFiles mine: holds text the page's content policy refuses/],
  ] satisfies [Record<string, any>, RegExp][]) {
    const r = checkBuilder(REPO, builderFile(t, { ...GOOD, agentFiles }, GOOD_BLOCKS));
    assert.ok(r.refusals.some(m => says.test(m)), JSON.stringify(r.refusals));
  }
});

// #262: Reset comes back to where the page started, Level 3 · Full, not the plain pact.
test('reset puts the usage value, every part and every agent back to where the page started, Level 3 · Full, and undo puts it all back', () => {
  const s = L.initialState();
  assert.equal(atDefaults(s), true);
  assert.equal(L.atStart(s), false, 'the plain pact is not where the page starts');
  assert.equal(L.buildFiles(L.startState()).length, 1, 'the page as it opens saves config.json alone');
  assert.deepEqual(L.buildFiles(s).map(f => f.path), ['config.json', 'blocks/tiers.md', 'blocks/workflow-software-delivery.md'], 'the plain pact text saves, as that text, each part the default edits');
  s.usage = 90;
  s.parts.moves[1].text = 'Mine.';
  // Every agent off its default, and a model added, so a reset that misses one fails.
  for (const a of Object.keys(s.agents)) s.agents[a].model = s.agents[a].model === 'opus' ? 'sonnet' : 'opus';
  assert.equal(Object.keys(s.agents).length, 9);
  s.models.push('claude-opus-5-5');
  assert.equal(atDefaults(s), false);
  const changed = JSON.stringify(s);
  const before = L.resetAll(s);
  assert.equal(before, changed);
  assert.equal(L.atStart(s), true);
  const start = L.initialState();
  L.takePreset(start, L.PACT.presets.find(p => p.id === 'level-3-full'), L.presetPicks(L.PACT.presets.find(p => p.id === 'level-3-full')));
  assert.deepEqual(JSON.parse(JSON.stringify(s)), JSON.parse(JSON.stringify(start)));
  // A reset page is at Level 3 · Full, the pact's default configuration: it saves the default as its base and nothing else (PACT-169).
  assert.deepEqual(JSON.parse(L.buildFiles(s).find(f => f.path === 'config.json').text), AT_DEFAULT);
  L.restoreAll(s, before);
  assert.equal(JSON.stringify(s), changed);
});
// #262: no setting is marked; a security-set lens off its default saves like a plain one, and no problem is found.
test('a security-set lens off its default saves like a plain one, with no warning', () => {
  const s = L.initialState();
  s.agents['integrity-lens'].effort = 'high';
  s.agents['behaviour-lens'].effort = 'high';
  s.agents['data-lens'].model = 'haiku';
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).agents, { 'behaviour-lens': { effort: 'high' }, 'data-lens': { model: 'haiku' }, 'integrity-lens': { effort: 'high' } });
  assert.deepEqual(L.problems(s), []);
});

// ------------------------------------------------------------ the page on a stub DOM

/**
 * Boot the page's script against a small stand-in for the DOM; returns the elements by id and helpers. `link` is the
 * window.pageLink a host gives the page, and `copies` whether the clipboard takes a text. `sent` lists each text either took,
 * and `saved` is what the last send said, then the files in its setup.
 */
function bootPage({ link = undefined as any, copies = true, page = PAGE, measure = null } = {}) {
  const script = pageScript(page);
  // With `measure`, a card's offsetHeight is what it says, and animation frames wait in a queue that `flush` runs once.
  const queue = [];
  class N {
    [key: string]: any;
    get offsetHeight() { return measure ? measure(this) : 0; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 1000, height: 700 }; }
    constructor(tag) { Object.assign(this, { tag, children: [], attrs: {}, hidden: false, textContent: '', listeners: {}, style: {}, dataset: {}, value: '' }); this.classList = { add() {}, remove() {}, toggle() {} }; }
    append(...c) { this.children.push(...c.map(x => (typeof x === 'string' ? Object.assign(new N('#text'), { textContent: x }) : x))); }
    replaceChildren(...c) { this.children = []; this.append(...c); }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k]; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(e, f) { (this.listeners[e] ||= []).push(f); }
    remove() {}
    focus() {}
    select() {}
    click() { (this.listeners.click || []).forEach(f => f({})); if (this.onclick) this.onclick({}); }
    get text() { return [this.textContent, ...this.children.map(c => c.text)].join(' ').replace(/\s+/g, ' ').trim(); }
  }
  const ids: Record<string, any> = {};
  const document = { createElement: t => new N(t), createTextNode: t => Object.assign(new N('#text'), { textContent: t }), getElementById: id => (ids[id] ||= new N('div')), documentElement: new N('html'), body: new N('body'), addEventListener() {} };
  const sent: { to: string, text: string }[] = [];
  const window = { localStorage: { getItem: () => null, setItem() {} }, scrollTo() {}, addEventListener() {}, ...(link && { pageLink: { on: link.on, send: async text => { sent.push({ to: 'chat', text }); return link.send(text); } } }) };
  const navigator = { clipboard: { writeText: async text => { if (!copies) throw new Error('x'); sent.push({ to: 'clipboard', text }); } } };
  vm.runInContext(script, vm.createContext({ TextEncoder, crypto: webcrypto, navigator, document, window, Node: N, ...timersNow(), performance: { now: () => 0 }, requestAnimationFrame: measure ? f => queue.push(f) : () => 0 }));
  const find = (n, pred, out = []) => { if (pred(n)) out.push(n); n.children.forEach(c => find(c, pred, out)); return out; };
  const button = (root, label) => find(root, n => n.tag === 'button' && n.text.startsWith(label))[0];
  const flush = () => queue.splice(0).forEach(f => f(1e6));
  const saved = () => [ids['output'].text, ...(sent.length ? JSON.parse(sent.at(-1)!.text).files.flatMap(f => [f.path, f.text]) : [])].join('\n');
  return { ids, find, button, flush, sent, saved };
}

/** Press Send to your agent, and wait for the dialog that every press ends in. */
const send = async P => {
  delete P.ids.export?.attrs.open;
  P.button(P.ids.actions, 'Send to your agent').click();
  await until(() => P.ids.export.attrs.open === '', 'the send ends');
};

/** Open Settings on a stub page and return the dialog's node. */
const openSettings = P => {
  P.button(P.ids.actions, 'Settings').click();
  return P.ids.settings;
};

/** Open Agents on a stub page, pick `name` when given, and return the dialog's node. */
const openAgents = (P, name?) => {
  P.button(P.ids.actions, 'Agents').click();
  if (name) P.find(P.ids.agents, n => n.tag === 'button' && n.text === name)[0].click();
  return P.ids.agents;
};

/** Type `text` into a box on a stub page, as the input event would. */
const typeInto = (box, text) => {
  box.value = text;
  box.listeners.input.forEach(f => f({}));
};

// The page's stub tests on labels and layout folded into this one smoke test (#262): the page boots, opens its
// dialogs, and an edited move reaches the saved configuration. How the page looks is the owner's to judge, in a browser.
// #262: a move typed with Windows line endings saves as one reflowed paragraph.
test('stub page: the page boots, Settings and Agents open, and an edited move saves as a replace edit with LF only', async () => {
  const P = bootPage();
  assert.ok(openAgents(P, 'data-lens').children.length, 'Agents opens');
  openSettings(P);
  typeInto(P.find(P.ids.settings, n => n.tag === 'textarea' && n.attrs['aria-label'] === 'Move 1 text')[0], 'I sense the work\r\nmy own way.');
  await send(P);
  assert.match(P.saved(), /"mark": "moves",\s*"op": "replace"/);
  assert.match(P.saved(), /I sense the work my own way\./);
  assert.doesNotMatch(P.saved(), /\r/);
});

// PACT-154 P1: the chat first, then the clipboard, then the text itself; each gets the same setup, whole.
test('stub page: a send goes to the chat, else to the clipboard, else into a text box, the same setup each time', async () => {
  const words = P => P.find(P.ids.output, n => /^(Sent|Copied|This browser)/.test(n.textContent)).map(n => n.textContent.split('.')[0]);
  const box = P => P.find(P.ids.output, n => n.tag === 'textarea')[0]?.value;
  const same = (text: string) => {
    const { page, sha256, ...rest } = JSON.parse(text);
    assert.match(page, /^[0-9a-f]{32}$/);
    assert.equal(sha256, createHash('sha256').update(JSON.stringify({ ...JSON.parse(text), sha256: undefined })).digest('hex'));
    return rest;
  };
  const on = async options => {
    const P = bootPage(options);
    await send(P);
    return { P, to: P.sent.map(s => s.to), says: words(P) };
  };
  const chat = await on({ link: { on: true, send: async () => true } });
  assert.deepEqual([chat.to, chat.says, box(chat.P)], [['chat'], ['Sent to your agent'], undefined]);
  const setup = same(chat.P.sent[0].text);
  assert.equal(setup.scriptorium, 1);
  for (const [why, link, to] of [
    ['no link', undefined, ['clipboard']],
    ['a link that is off', { on: false, send: async () => true }, ['clipboard']],
    ['a send not taken', { on: true, send: async () => false }, ['chat', 'clipboard']],
    ['a send that throws', { on: true, send: async () => { throw new Error('x'); } }, ['chat', 'clipboard']],
  ] as const) {
    const copy = await on({ link });
    assert.deepEqual([copy.to, copy.says], [to, ['Copied']], why);
    assert.deepEqual(same(copy.P.sent.at(-1)!.text), setup, why);
  }
  const shown = await on({ copies: false });
  assert.deepEqual([shown.to, shown.says], [[], ['This browser would not copy it']]);
  assert.deepEqual(same(box(shown.P)), setup);
});

// PACT-154 P2: an error stops the send; a warning goes along with it.
test('stub page: an error to fix sends and copies nothing, and a warning alone does not stop a send', async t => {
  const P = bootPage({ link: { on: true, send: async () => true } });
  const usage = () => P.find(openSettings(P), n => n.tag === 'input' && n.attrs.type === 'number' && n.attrs['aria-label'] === 'Weekly limit, percent')[0];
  typeInto(usage(), '400');
  await send(P);
  assert.deepEqual(P.sent, []);
  assert.match(P.ids.output.text, /Nothing was sent\. Fix what is marked Fix.*Fix · usage-pause/);
  typeInto(usage(), '80');
  await send(P);
  assert.equal(P.sent.length, 1);
  assert.doesNotMatch(P.ids.output.text, /Nothing was sent/);
  const { tiers } = copyParts(DEFAULT_PARTS);
  tiers[0].build = 'executor model, medium (mine: low)';
  const warned = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { ...GOOD, tiers })) });
  await send(warned);
  assert.equal(warned.sent.length, 1);
  assert.match(warned.ids.output.text, /Check · tiers · .*mine.*Copied/);
});

// PACT-154 P8: one button, no way to write a file, and no two switches with one name.
test('the page holds no Export, no folder save and no download, and each switch on the canvas has its own name', () => {
  assert.doesNotMatch(PAGE, /showDirectoryPicker|createObjectURL|Save to a folder|\bdownload:/);
  const P = bootPage();
  assert.equal(P.button(P.ids.actions, 'Export'), undefined);
  assert.equal(P.button(P.ids.actions, 'Send to your agent').attrs['data-send'], '');
  const book = () => P.find(P.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'Active playbook')[0];
  const books = book().children.map(o => o.attrs.value ?? o.value);
  assert.equal(books.length, 4);
  for (const id of books) {
    book().value = id;
    book().listeners.change.forEach(f => f({}));
    // Two blank ones of each kind say the same, so they are numbered.
    for (const kind of ['Condition', 'Skill']) for (let n = 0; n < 2; n += 1) P.find(P.ids.wf, x => x.className === 'wf-lib' && x.text.startsWith(kind))[0].click();
    const names = P.find(P.ids.wf, n => n.attrs.role === 'switch' && n.className === 'wf-sw').map(n => n.attrs['aria-label']);
    assert.ok(names.length > 4, `${id}: ${names.length}`);
    assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], id);
  }
});

/** What the stub tests of the Agents dialog use: its controls by name, and a change made to one. */
const inAgents = P => {
  const labelled = label => P.find(P.ids.agents, n => n.attrs['aria-label'] === label)[0];
  const change = (label, value) => {
    const node = labelled(label);
    node[typeof value === 'boolean' ? 'checked' : 'value'] = value;
    node.listeners.change.forEach(f => f({}));
  };
  const app = name => P.find(P.ids.agents, n => n.attrs['data-focus'] === `${name} app`)[0].click();
  /** Open one of the dialog's folds, as a press on it does. */
  const open = title => {
    const d = P.find(P.ids.agents, n => n.tag === 'details' && n.children[0].text === title)[0];
    d.open = true;
    d.listeners.toggle.forEach(f => f({}));
  };
  return { labelled, change, app, open };
};
const exported = async P => {
  await send(P);
  return P.saved();
};

// PACT-105 S11, C24; PACT-429: the Agents dialog's controls reach the saved configuration and the read-only views.
test('stub page: in Agents, an app left out, a model and an added app reach the save, and each file received is shown', async () => {
  const P = bootPage();
  const box = openAgents(P);
  const { labelled, change, app, open } = inAgents(P);
  open('What each app receives');
  assert.match(box.text, /~\/\.claude\/CLAUDE\.md/);
  change('Claude Code: planning model', 'sonnet');
  app('Codex');
  assert.equal(labelled('Claude Code: planning model'), undefined, 'only the app picked is shown');
  change('Install into Codex', false);
  open('Add an app of your own');
  for (const [field, value] of [['id', 'mine'], ['name', 'My app'], ['detect folder', '~/.mine'], ['rules file', '/etc/RULES.md']]) typeInto(labelled(`New app: ${field}`), value);
  P.button(box, 'Add this app').click();
  assert.match(box.text, /Not added: .*~\//);
  typeInto(labelled('New app: rules file'), '~/.mine/RULES.md');
  change('New app: installed without a list', false);
  P.button(box, 'Add this app').click();
  assert.doesNotMatch(box.text, /Not added/);
  assert.equal(labelled('Install into My app').checked, true, 'the new app is the one shown');
  assert.match(box.text, /~\/\.mine\/RULES\.md/);
  const saved = (await exported(P));
  assert.match(saved, /"install": \[\s*"claude",\s*"antigravity",\s*"mine"\s*\]/);
  assert.match(saved, /"planning": "sonnet"/);
  assert.match(saved, /"path": "~\/\.mine\/RULES\.md"/);
  assert.match(saved, /"defaultInstall": false/);
  // PACT-384 C8: a model Antigravity has no display name for is said beside it.
  app('Antigravity');
  assert.doesNotMatch(box.text, /runs? on the session’s model/);
  change('Antigravity: light model', '__other__');
  assert.match(box.text, /Write <effort> where the effort goes\./);
  change('Antigravity: light model, by name', 'my-light');
  await until(() => /no name for the model of scout/.test(box.text), 'the panel is drawn again');
});

// PACT-429 claims 1, 2 and 6: the efforts are in Agents alone, for the tiers as Settings has them.
test('stub page: Agents sets each tier\'s three efforts, a tier edited in Settings shows there at once, and Settings and the canvas hold no effort', async () => {
  const P = bootPage();
  openAgents(P);
  const { labelled, change, app } = inAgents(P);
  const efforts = root => P.find(root, n => n.tag === 'select' && / effort$/.test(n.attrs['aria-label'] ?? '')).map(n => n.attrs['aria-label']);
  assert.deepEqual(efforts(P.ids.agents).slice(0, 9), ['Quick', 'Standard', 'Thorough'].flatMap(t => ['planning', 'building', 'light'].map(w => `Claude Code, ${t}: ${w} effort`)));
  app('Antigravity');
  assert.deepEqual(labelled('Antigravity, Quick: light effort').children.map(o => o.attrs.value), ['low', 'medium', 'high', 'xhigh'], 'only efforts the app takes');
  change('Antigravity, Quick: light effort', 'high');
  assert.match((await exported(P)), /light model, low \(claude: low, codex: low, antigravity: high\)/);
  assert.match(P.ids.agents.text, /No stage does yet\./);
  // Copy, and the Undo it offers, are the panel's own buttons.
  const copied = /light model, low \(claude: high, codex: high, antigravity: high\)|light model, high/;
  assert.doesNotMatch((await exported(P)), copied);
  P.button(P.ids.agents, 'Copy').click();
  assert.match((await exported(P)), copied);
  P.button(P.ids.agents, 'Undo').click();
  assert.doesNotMatch((await exported(P)), copied);
  openSettings(P);
  assert.deepEqual(efforts(P.ids.settings), []);
  P.find(P.ids.settings, n => n.attrs['aria-label'] === 'Remove Quick')[0].click();
  openAgents(P);
  assert.ok(!efforts(P.ids.agents).some(l => l.includes('Quick')), 'a removed tier leaves Agents');
  openSettings(P);
  P.button(P.ids.settings, 'Undo').click();
  openAgents(P);
  assert.ok(efforts(P.ids.agents).some(l => l.includes('Quick')), 'Undo brings it back');
  openSettings(P);
  const inSettings = label => P.find(P.ids.settings, n => n.attrs['aria-label'] === label)[0];
  typeInto(inSettings('Tier 1 name'), 'Tiny');
  inSettings('Tier 1 name').listeners.change.forEach(f => f({}));
  await until(() => inSettings('Move Tiny down'), 'the tiers are drawn again');
  inSettings('Move Tiny down').click();
  openAgents(P);
  assert.deepEqual(efforts(P.ids.agents).slice(0, 4).map(l => l.split(':')[0]), ['Antigravity, Standard', 'Antigravity, Standard', 'Antigravity, Standard', 'Antigravity, Tiny']);
  openCard(P, P.find(P.ids.wf, n => cardClasses(n).includes('wf-node') && n.dataset.id === 'build')[0]);
  assert.deepEqual(efforts(P.ids.wf), []);
  const model = P.find(P.ids.wf, n => n.attrs['aria-label'] === 'model')[0];
  assert.deepEqual(model.children.map(o => o.text), ['The Plan column', 'The Build column', 'The Light column', 'None']);
  model.value = 'light';
  model.listeners.change.forEach(f => f({}));
  openAgents(P);
  assert.match(P.ids.agents.text, /These do: Build\./);
});

// PACT-429 claim 7, PACT-154 P4: the folder holds what the page shows, also after a second send, or the save says why not.
/** A made-up home for each weekly limit in `usages`, whose pact folder holds it, and one page whose sends are saved into the one picked. */
function savingPage(t, ...usages) {
  const homes = usages.map(usage => {
    const home = tempDir(t, 'pact-saving-');
    mkdirSync(join(home, '.pact'));
    writeFileSync(join(home, '.pact', 'config.json'), JSON.stringify({ schema: 1, settings: { 'usage-pause': usage } }));
    return home;
  });
  const P = bootPage();
  const at = (n, name) => join(homes[n], '.pact', name);
  /** Set the weekly limit, tick agent identity or write the first move, send, save into home `n`, and return the script's words. */
  const save = async (n, { identity, move }: { identity?: boolean, move?: string } = {}) => {
    const box = P.find(openSettings(P), x => x.tag === 'input' && x.attrs.type === 'checkbox' && /agent-identity/.test(x.attrs['aria-label'] ?? ''))[0];
    if (identity !== undefined) {
      box.checked = identity;
      box.listeners.change.forEach(f => f({}));
    }
    if (move !== undefined) typeInto(P.find(P.ids.settings, x => x.attrs['aria-label'] === 'Move 1 text')[0], move);
    await send(P);
    return saveSetup(homes[n], P.sent.at(-1)!.text).out;
  };
  const config = n => JSON.parse(readFileSync(at(n, 'config.json'), 'utf8'));
  return { homes, at, save, config, settings: n => config(n).settings };
}

test('a setting changed, sent, changed back and sent again is the folder\'s first value, a save that failed part way included', async t => {
  const { at, save, config, settings } = savingPage(t, 90);
  await save(0, { identity: true });
  assert.deepEqual(settings(0), { 'usage-pause': 90, 'agent-identity': true });
  assert.doesNotMatch(await save(0, { identity: false }), /changed after the Scriptorium page/);
  assert.deepEqual(settings(0), { 'usage-pause': 90 });
  // A block file that can't be written stops the save after it wrote config.json.
  mkdirSync(at(0, 'blocks'));
  writeFileSync(at(0, 'blocks/moves.md'), 'old\n');
  chmodSync(at(0, 'blocks/moves.md'), 0o444);
  assert.match(await save(0, { identity: true, move: 'Mine.' }), /^REFUSED: .*stopped part way\. \[write\]$/m);
  assert.deepEqual([settings(0), config(0).edits.length], [{ 'usage-pause': 90, 'agent-identity': true }, 1]);
  chmodSync(at(0, 'blocks/moves.md'), 0o644);
  assert.doesNotMatch(await save(0, { identity: false, move: DEFAULT_PARTS.moves[0].text }), /changed after the Scriptorium page/);
  assert.deepEqual([settings(0), config(0).edits], [{ 'usage-pause': 90 }, undefined]);
});

test('a save into one folder never takes a value from another the page was saved into', async t => {
  const { save, settings } = savingPage(t, 90, 70);
  await save(0, { identity: true });
  await save(1);
  await save(0, { identity: false });
  await save(1);
  assert.deepEqual([settings(0), settings(1)], [{ 'usage-pause': 90 }, { 'usage-pause': 70 }]);
});

test('a page opened later keeps what an earlier one saved', async t => {
  const first = savingPage(t, 90);
  await first.save(0, { identity: true });
  const later = bootPage();
  typeInto(later.find(openSettings(later), x => x.attrs['aria-label'] === 'Move 1 text')[0], 'Mine.');
  await send(later);
  assert.equal(saveSetup(first.homes[0], later.sent[0].text).code, 0);
  assert.deepEqual([first.settings(0), first.config(0).edits.length], [{ 'usage-pause': 90, 'agent-identity': true }, 1]);
});

test('a folder changed between two saves is used as it stands, even back at an earlier save, and the save says so', async t => {
  const { at, save, settings } = savingPage(t, 90);
  await save(0, { identity: true });
  const earlier = readFileSync(at(0, 'config.json'), 'utf8');
  await save(0, { identity: false });
  writeFileSync(at(0, 'config.json'), earlier);
  assert.match(await save(0), /config\.json changed after the Scriptorium page's last save\..*config\.json\.bak/);
  assert.deepEqual(settings(0), { 'usage-pause': 90, 'agent-identity': true });
  assert.equal(readFileSync(at(0, 'config.json.bak'), 'utf8'), earlier);
  writeFileSync(at(0, 'builder.json'), '{"schema":1,"base":"default","mine":1}');
  assert.match(await save(0), /builder\.json changed after the Scriptorium page's last save\..*builder\.json\.bak/);
  assert.equal(JSON.parse(readFileSync(at(0, 'builder.json'), 'utf8')).mine, 1);
  rmSync(at(0, 'config.json'));
  assert.match(await save(0), /config\.json was gone from the folder/);
  assert.doesNotMatch(await save(0), /changed after|was gone/);
});

// PACT-429 claim 3: each saved oddity shows, with the one control that ends it.
test('stub page: a tier with no plan, a tier on another model, an agent on a plain model and a route of its own each show, with a way out', t => {
  const { tiers, sensitive } = copyParts(DEFAULT_PARTS);
  Object.assign(tiers[0], { plan: 'none', build: 'executor model, low' });
  tiers[1].build = 'fable, high';
  sensitive.build = 'executor model, max (gone: low)';
  const P = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { ...GOOD, tiers, sensitive, agentFiles: { scout: L.PACT.agents.find(a => a.name === 'scout').file.replace(/^model: .*$/m, 'model: my-model') } })) });
  const box = openAgents(P, 'scout');
  const { labelled, change } = inAgents(P);
  const press = text => P.button(box, text).click();
  assert.equal(labelled('Claude Code, Quick: planning effort').value, 'none');
  assert.match(box.text, /no plan \(saved\)/);
  change('Claude Code, Quick: planning effort', 'low');
  assert.doesNotMatch(box.text, /no plan \(saved\)/);
  assert.match(box.text, /Runs on fable/);
  press('Use the building model');
  assert.doesNotMatch(box.text, /Runs on fable/);
  assert.match(box.text, /names the app gone, which this page doesn't know\. NEXT: take it out/);
  press('Take gone out');
  assert.doesNotMatch(box.text, /names the app gone/);
  assert.ok(labelled('Claude Code, sensitive work: building effort'));
  press('Follow ');
  assert.equal(labelled('Claude Code, sensitive work: building effort'), undefined);
  assert.match(box.text, /Runs on my-model in every app/);
  press('Use one of the three models');
  assert.equal(labelled('scout model').value, 'light');
});

// PACT-96 S6, C6: cards of different heights; after the first draw and after Arrange, no two cards' boxes overlap.
test('stub page: the first layout after the first draw, and Arrange, stack cards by their rendered height so no two overlap', () => {
  const SIZE = { 'wf-stage': [200, 70], 'wf-cond': [168, 130], 'wf-skill': [188, 140], 'wf-agent': [168, 28] };
  const classes = n => String(n.className || '').split(' ');
  const sizeOf = n => Object.entries(SIZE).find(([c]) => classes(n).includes(c));
  const P = bootPage({ measure: n => (sizeOf(n) ? sizeOf(n)[1][1] : 0) });
  const boxes = () => P.find(P.ids.wf, n => classes(n).includes('wf-node')).map(n => ({ id: n.dataset.id, x: parseFloat(n.style.left), y: parseFloat(n.style.top), w: sizeOf(n)[1][0], h: sizeOf(n)[1][1] }));
  const overlapping = () => {
    const b = boxes();
    const hits = [];
    for (let i = 0; i < b.length; i += 1) for (let j = i + 1; j < b.length; j += 1) if (b[i].x < b[j].x + b[j].w && b[j].x < b[i].x + b[i].w && b[i].y < b[j].y + b[j].h && b[j].y < b[i].y + b[i].h) hits.push(`${b[i].id} / ${b[j].id}`);
    return hits;
  };
  P.flush();
  assert.ok(boxes().length > 20, 'the graph is drawn');
  assert.deepEqual(overlapping(), [], 'after the first draw');
  P.button(P.ids.wf, 'Arrange').click();
  P.flush();
  assert.deepEqual(overlapping(), [], 'after Arrange');
});

// PACT-96 S7, S8, C7: a card's words are clamped to three lines with the whole text in the tooltip; "In your words" is a textarea, one line in effect.
test('stub page: card words carry a three-line clamp and their full text, and "In your words" is a three-row text box that turns a newline into a space', async () => {
  const P = bootPage();
  const classes = n => String(n.className || '').split(' ');
  const words = () => P.find(P.ids.wf, n => classes(n).includes('wf-words'));
  assert.ok(words().length > 10, 'the cards draw their words');
  for (const w of words()) assert.equal(w.attrs['data-vl-help'], undefined, 'the help is on the card, not the span (C12)');
  assert.match(PAGE, /\.wf-words \{[^}]*display: -webkit-box;[^}]*-webkit-line-clamp: 3;[^}]*overflow: hidden/);
  const card = P.find(P.ids.wf, n => classes(n).includes('wf-skill') && n.text.includes('during grilling'))[0];
  card.listeners.keydown.forEach(f => f({ key: 'Enter', target: card }));
  const box = P.find(P.ids.wf, n => n.attrs['aria-label'] === 'In your words')[0];
  assert.equal(box.tag, 'textarea');
  assert.equal(box.attrs.rows, '3');
  typeInto(box, 'when two\nthings are linked');
  assert.equal(box.value, 'when two things are linked');
  assert.ok(words().some(w => w.textContent === 'when two things are linked'), 'the card shows what was typed');
  await send(P);
  assert.match(P.saved(), /when two things are linked/);
  // An offer's inspector takes the same box once it is offered "in your words".
  const offer = P.find(P.ids.wf, n => classes(n).includes('wf-cond'))[0];
  offer.listeners.keydown.forEach(f => f({ key: 'Enter', target: offer }));
  const when = P.find(P.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'when')[0];
  when.value = 'words';
  when.listeners.change.forEach(f => f({}));
  const offerBox = P.find(P.ids.wf, n => n.attrs['aria-label'] === 'In your words')[0];
  assert.equal(offerBox.tag, 'textarea');
  assert.equal(offerBox.attrs.rows, '3');
  typeInto(offerBox, 'the change\ntouches billing');
  assert.equal(offerBox.value, 'the change touches billing');
});

/** A card's stand-in sizes for the stub canvas, by class: [width, height]. */
const CARD_SIZE = { 'wf-stage': [200, 70], 'wf-cond': [168, 130], 'wf-skill': [188, 140], 'wf-agent': [168, 28] };
const cardClasses = n => String(n.className || '').split(' ');
const cardSize = n => Object.entries(CARD_SIZE).find(([c]) => cardClasses(n).includes(c));
/** Open a card's inspector on a stub page, as Enter on the focused card does. */
const openCard = (P, card) => card.listeners.keydown.forEach(f => f({ key: 'Enter', target: card }));

// PACT-96 C10: a card that grows or shrinks after an edit moves the cards below it in its column, and only those.
test('stub page: an edit that changes a card\'s height moves the cards below it in the same column by the difference, recorded as one undo step', () => {
  const grown = {};
  const P = bootPage({ measure: n => (cardSize(n) ? (grown[n.dataset.id] ?? cardSize(n)[1][1]) : 0) });
  const boxes = () => Object.fromEntries(P.find(P.ids.wf, n => cardClasses(n).includes('wf-node')).map(n => [n.dataset.id, { x: parseFloat(n.style.left), y: parseFloat(n.style.top), h: (grown[n.dataset.id] ?? cardSize(n)[1][1]), w: cardSize(n)[1][0] }]));
  const overlapping = b => {
    const v = Object.entries<any>(b);
    const hits = [];
    for (let i = 0; i < v.length; i += 1) for (let j = i + 1; j < v.length; j += 1) {
      const [, p] = v[i];
      const [, q] = v[j];
      if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) hits.push(`${v[i][0]} / ${v[j][0]}`);
    }
    return hits;
  };
  P.flush();
  const before = boxes();
  assert.deepEqual(overlapping(before), []);
  const edited = 'plan-eagle-eye';
  const below = Object.keys(before).filter(id => before[id].x === before[edited].x && before[id].y > before[edited].y);
  assert.ok(below.length >= 2, 'cards stand below it in its column');
  const card = P.find(P.ids.wf, n => cardClasses(n).includes('wf-node') && n.dataset.id === edited)[0];
  openCard(P, card);
  grown[edited] = before[edited].h + 50;
  typeInto(P.find(P.ids.wf, n => n.attrs['aria-label'] === 'In your words')[0], 'a much longer way of saying when two questions are linked');
  const after = boxes();
  for (const id of Object.keys(before)) {
    const moved = below.includes(id) || below.some(b => id.startsWith(`${b}/`));
    assert.deepEqual([after[id].x, after[id].y], [before[id].x, before[id].y + (moved ? 50 : 0)], id);
  }
  assert.deepEqual(overlapping(after), [], 'nothing overlaps after the edit');
  // One undo step takes the words and the move back together.
  const undo = P.find(P.ids.wf, n => n.tag === 'button' && n.attrs['aria-label'] === 'Undo')[0];
  assert.equal(undo.disabled, false);
  undo.click();
  assert.deepEqual(boxes(), Object.fromEntries(Object.entries<any>(before).map(([id, b]) => [id, { ...b, h: id === edited ? b.h + 50 : b.h }])));
  assert.equal(undo.disabled, true, 'the edit and its move were one step');
  // Redo puts the words and the move back together.
  P.find(P.ids.wf, n => n.tag === 'button' && n.attrs['aria-label'] === 'Redo')[0].click();
  assert.deepEqual(boxes(), after);
});

// PACT-96 C10 (F1): a grown condition moves the cards below it and their lenses; the same height again moves nothing; a shrink moves them up.
test('stub page: a grown condition moves the cards below it and their lenses, a second edit at that height moves nothing, and a shrink moves them back up', () => {
  const grown = {};
  const P = bootPage({ measure: n => (cardSize(n) ? (grown[n.dataset.id] ?? cardSize(n)[1][1]) : 0) });
  const at = () => Object.fromEntries(P.find(P.ids.wf, n => cardClasses(n).includes('wf-node')).map(n => [n.dataset.id, [parseFloat(n.style.left), parseFloat(n.style.top)]]));
  P.flush();
  const start = at();
  const edited = 'design-spec-pair';
  const [ex, ey] = start[edited];
  const below = Object.keys(start).filter(id => !id.startsWith(`${edited}/`) && id !== edited && (id.includes('/') ? start[id.split('/')[0]][0] === ex && start[id.split('/')[0]][1] > ey : start[id][0] === ex && start[id][1] > ey));
  assert.ok(below.some(id => id.includes('/')), 'a condition with lenses stands below it');
  assert.ok(below.some(id => !id.includes('/')), 'cards stand below it');
  const shifted = by => Object.fromEntries(Object.entries<any>(start).map(([id, [x, y]]) => [id, [x, y + (below.includes(id) ? by : 0)]]));
  openCard(P, P.find(P.ids.wf, n => cardClasses(n).includes('wf-node') && n.dataset.id === edited)[0]);
  grown[edited] = cardSize(P.find(P.ids.wf, n => n.dataset.id === edited)[0])[1][1] + 50;
  const when = P.find(P.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'when')[0];
  when.value = 'words';
  when.listeners.change.forEach(f => f({}));
  assert.deepEqual(at(), shifted(50), 'the cards below and their lenses moved down by the growth, and nothing else');
  const words = () => P.find(P.ids.wf, n => n.attrs['aria-label'] === 'In your words')[0];
  typeInto(words(), 'a second edit at the same height');
  assert.deepEqual(at(), shifted(50), 'the same height again moves nothing');
  delete grown[edited];
  typeInto(words(), 'short');
  assert.deepEqual(at(), start, 'a shrink moves them back up');
});

// PACT-96 C14: one stacking pass, after the first draw and on Arrange: a saved layout that collides opens clear, and Arrange ignores what was saved.
test('stub page: a saved layout that collides opens with no overlaps, positions that do not collide stay put, a card a little out of its column is stacked with it, and Arrange ignores saved positions', t => {
  const stages = ['plan', 'design', 'build', 'test', 'deploy', 'maintain'];
  const saved = {};
  const graph = g => {
    stages.forEach((s, i) => {
      const x = 40 + i * 420;
      saved[s] = [x, 60];
      const inStage = [...g.offers.filter(o => o.stage === s), ...g.skills.filter(k => k.stage === s)];
      inStage.forEach((n, j) => {
        // Spread wide in the test column, packed on top of each other elsewhere; one card in the plan column a little to the right.
        saved[n.id] = [s === 'plan' && n.id === 'plan-diagnose' ? x + 60 : x, s === 'test' ? 200 + j * 400 : 200 + j * 50];
      });
    });
    for (const o of g.offers) o.agents.forEach((a, k) => { saved[`${o.id}/${a}`] = [saved[o.id][0] + 200, saved[o.id][1] + k * 40]; });
    g.layout = Object.fromEntries(Object.entries<any>(saved).map(([id, [x, y]]) => [id, { x, y }]));
  };
  const preset = JSON.parse(readFileSync(join(REPO, 'builder', 'presets', 'level-3-full.json'), 'utf8')).workflowGraph;
  graph(preset);
  const page = buildPage(REPO, PAGE, builderFile(t, { ...GOOD, workflowGraph: preset }, GOOD_BLOCKS));
  const P = bootPage({ page, measure: n => (cardSize(n) ? cardSize(n)[1][1] : 0) });
  const boxes = () => P.find(P.ids.wf, n => cardClasses(n).includes('wf-node')).map(n => ({ id: n.dataset.id, x: parseFloat(n.style.left), y: parseFloat(n.style.top), w: cardSize(n)[1][0], h: cardSize(n)[1][1] }));
  const overlapping = () => {
    const b = boxes();
    const hits = [];
    for (let i = 0; i < b.length; i += 1) for (let j = i + 1; j < b.length; j += 1) if (b[i].x < b[j].x + b[j].w && b[j].x < b[i].x + b[i].w && b[i].y < b[j].y + b[j].h && b[j].y < b[i].y + b[i].h) hits.push(`${b[i].id} / ${b[j].id}`);
    return hits;
  };
  const byId = () => Object.fromEntries(boxes().map(b => [b.id, b]));
  assert.ok(Object.keys(saved).length > 40);
  P.flush();
  const opened = byId();
  assert.deepEqual(overlapping(), [], 'a layout that collided opens with no overlaps');
  for (const [id, [x, y]] of Object.entries<any>(saved)) {
    assert.equal(opened[id].x, x, `${id}: x is kept`);
    assert.ok(opened[id].y >= y, `${id}: a card moves down, never up`);
    if (id.startsWith('test-') || stages.includes(id)) assert.equal(opened[id].y, y, `${id}: nothing collides there, so it stays put`);
  }
  assert.equal(opened['plan-grill-with-docs'].y, saved['plan-grill-with-docs'][1], 'the first card of a column stays where it was saved');
  assert.ok(opened['plan-eagle-eye'].y >= opened['plan-grill-with-docs'].y + opened['plan-grill-with-docs'].h, 'a card is pushed below the one above it');
  assert.ok(opened['plan-arena'].y > saved['plan-arena'][1], 'a card in a pile is pushed down');
  P.button(P.ids.wf, 'Arrange').click();
  P.flush();
  const arranged = byId();
  assert.deepEqual(overlapping(), [], 'after Arrange');
  assert.deepEqual([arranged['plan-diagnose'].x, arranged['plan-grill-with-docs'].x], [40, 40], 'Arrange puts a card back in its column');
  assert.equal(arranged['plan-grill-with-docs'].y, 200);
});

// PACT-96 C14: a card added to the builder file after its layout was saved opens in its stage's column, after the card before it, never above the stages.
test('stub page: a skill the saved layout does not hold yet opens in its column after the skill before it, with no overlaps', t => {
  const preset = JSON.parse(readFileSync(join(REPO, 'builder', 'presets', 'level-3-full.json'), 'utf8')).workflowGraph;
  const P0 = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { ...GOOD, workflowGraph: structuredClone(preset) }, GOOD_BLOCKS)), measure: n => (cardSize(n) ? cardSize(n)[1][1] : 0) });
  P0.flush();
  P0.button(P0.ids.wf, 'Arrange').click();
  P0.flush();
  const layout = {};
  for (const n of P0.find(P0.ids.wf, n => cardClasses(n).includes('wf-node'))) layout[n.dataset.id] = { x: parseFloat(n.style.left), y: parseFloat(n.style.top) };
  const g = structuredClone(preset);
  const at = g.skills.findIndex(k => k.id === 'plan-grill-with-docs');
  g.skills.splice(at + 1, 0, { id: 'plan-late', stage: 'plan', skill: 'domain-modeling', mode: 'used', when: 'tiers', words: '', tiers: ['standard', 'thorough'], on: true });
  g.layout = layout;
  const P = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { ...GOOD, workflowGraph: g }, GOOD_BLOCKS)), measure: n => (cardSize(n) ? cardSize(n)[1][1] : 0) });
  P.flush();
  const b = Object.fromEntries(P.find(P.ids.wf, n => cardClasses(n).includes('wf-node')).map(n => [n.dataset.id, { x: parseFloat(n.style.left), y: parseFloat(n.style.top), h: cardSize(n)[1][1] }]));
  assert.equal(b['plan-late'].x, b['plan-grill-with-docs'].x, 'the new card is in its stage column');
  assert.ok(b['plan-late'].y >= b['plan-grill-with-docs'].y + b['plan-grill-with-docs'].h, 'it opens below the skill before it');
  assert.ok(b['plan-late'].y > b.plan.y, 'never above its stage');
  assert.ok(b['plan-eagle-eye'].y >= b['plan-late'].y + b['plan-late'].h, 'the skill after it moves down to make room');
});

// PACT-96 (the owner, in chat): the Presets list marks the preset whose parts are the ones in effect, so a person on Level 3 sees it.
test('stub page: the Presets list marks Level 3 as in effect on a fresh open and when the builder file holds its parts, and marks none once a part differs', t => {
  const level3 = JSON.parse(readFileSync(join(REPO, 'builder', 'presets', 'level-3-full.json'), 'utf8'));
  const marked = P => {
    P.button(P.ids.actions, 'Presets').click();
    const on = P.find(P.ids.presets, n => n.tag === 'button' && n.attrs['aria-pressed'] === 'true');
    // The ghost style sets a dark text colour that would sit on the pressed chip's dark fill.
    for (const n of on) assert.ok(!cardClasses(n).includes('vl-tool-chip--ghost'),'a pressed chip drops the ghost style');
    return on.map(n => n.text);
  };
  assert.deepEqual(marked(bootPage({})), ['Level 3 · Full'], 'a fresh open lands on Level 3');
  const parts = { tiers: level3.tiers, sensitive: level3.sensitive, workflowGraph: { ...level3.workflowGraph, layout: { plan: { x: 300, y: 60 } } }, costLimits: level3.costLimits };
  const same = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { ...GOOD, ...parts }, GOOD_BLOCKS)) });
  assert.deepEqual(marked(same), ['Level 3 · Full'], 'a builder file holding Level 3, saved layout and all, is on Level 3');
  const costLimits = parts.costLimits.map((c, i) => (i ? c : { ...c, limit: '5' }));
  const changed = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { ...GOOD, ...parts, costLimits }, GOOD_BLOCKS)) });
  assert.deepEqual(marked(changed), [], 'one part changed: no preset is in effect');
});

// PACT-96 C12 (F2): a card that takes the focus off the view is brought into it, and the canvas's own scroll, which would hide the help, stays at 0.
test('stub page: focusing a card that is off the view pans it into view and leaves the canvas unscrolled; a card already in view leaves the view alone', () => {
  const P = bootPage({ measure: n => (cardSize(n) ? cardSize(n)[1][1] : 0) });
  P.flush();
  const canvas = P.find(P.ids.wf, n => cardClasses(n).includes('wf-canvas'))[0];
  const world = P.find(P.ids.wf, n => cardClasses(n).includes('wf-world'))[0];
  const card = id => P.find(P.ids.wf, n => cardClasses(n).includes('wf-node') && n.dataset.id === id)[0];
  const view = () => {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(world.style.transform);
    return { x: Number(m[1]), y: Number(m[2]), k: Number(m[3]) };
  };
  const onScreen = c => {
    const v = view();
    const [w, h] = cardSize(c)[1];
    const [x, y] = [parseFloat(c.style.left) * v.k + v.x, parseFloat(c.style.top) * v.k + v.y];
    return x >= 0 && y >= 0 && x + w * v.k <= 1000 && y + h * v.k <= 700;
  };
  const focus = c => {
    // The browser scrolls the canvas to reveal the card it focuses; the page must answer by moving the view instead.
    canvas.scrollLeft = 900;
    canvas.scrollTop = 300;
    c.listeners.focus.forEach(f => f({ target: c }));
  };
  const near = card('plan-grill-with-docs');
  focus(near);
  assert.ok(onScreen(near));
  const kept = view();
  for (const id of ['maintain-augur', 'plan-arena', 'deploy-pr']) {
    focus(card(id));
    assert.ok(onScreen(card(id)), `${id} is in view`);
    assert.deepEqual([canvas.scrollLeft, canvas.scrollTop], [0, 0], `${id}: the canvas is not left scrolled`);
  }
  focus(near);
  assert.ok(onScreen(near), 'back to the first card');
  assert.notDeepEqual(view(), kept, 'the view moved to follow the focus');
  const here = view();
  focus(near);
  assert.deepEqual(view(), here, 'a card already in view leaves the view alone');
});

// PACT-96 C11: a command the check refuses shows its rule under the field and a mark on the card, and both clear once it is valid.
test('stub page: an invalid command shows its rule under the field, linked by aria-describedby, and marks the skill card; a valid one clears both', () => {
  const P = bootPage();
  const card = id => P.find(P.ids.wf, n => cardClasses(n).includes('wf-node') && n.dataset.id === id)[0];
  openCard(P, card('plan-impeccable-shape'));
  const box = () => P.find(P.ids.wf, n => n.attrs['aria-label'] === 'Command')[0];
  const note = () => P.find(P.ids.wf, n => n.attrs.id === box().attrs['aria-describedby'])[0];
  assert.equal(box().value, 'shape');
  assert.ok(box().attrs['aria-describedby'] && note(), 'the field is linked to its message');
  // The field's help must not cover its error: no help note sits on the box or on anything that holds the box or the message, and none holds the rule.
  const helped = P.find(P.ids.wf, n => n.attrs['data-vl-help'] !== undefined);
  assert.ok(helped.some(n => /command of the skill/.test(n.attrs['data-vl-help'])), 'the field still has its help');
  const fieldAndNote = [box(), note()];
  for (const n of helped) {
    assert.doesNotMatch(n.attrs['data-vl-help'], /Lowercase letters/);
    assert.deepEqual(P.find(n, x => fieldAndNote.includes(x)), [], `the help on "${n.attrs['data-vl-help'].slice(0, 30)}" holds neither the box nor its message`);
  }
  assert.equal(note().hidden, true, 'a valid command shows no message');
  typeInto(box(), 'Bad cmd');
  assert.equal(note().hidden, false);
  assert.equal(note().textContent, 'Lowercase letters, digits and hyphens, starting with a letter; up to 40 characters.');
  assert.equal(box().attrs['aria-invalid'], 'true');
  const marked = card('plan-impeccable-shape');
  assert.ok(cardClasses(marked).includes('wf-bad'));
  assert.match(marked.text, /⚠/);
  assert.match(marked.attrs['aria-label'], /command Bad cmd is invalid/);
  typeInto(box(), 'shape');
  assert.equal(note().hidden, true);
  assert.equal(box().attrs['aria-invalid'], 'false');
  const clean = card('plan-impeccable-shape');
  assert.ok(!cardClasses(clean).includes('wf-bad'));
  assert.doesNotMatch(clean.text, /⚠/);
  assert.doesNotMatch(clean.attrs['aria-label'], /invalid/);
});

// PACT-99 C1, C2: a skill's place in its stage's run order, ↑ and ↓ that move it past its neighbour there only,
// the focus kept on the button, and the saved builder file and the rules in the new order.
test('stub page: ↓ moves a Plan skill one place later among Plan\'s skills only; the line, the focus, the saved file and the rules follow', async () => {
  const P = bootPage();
  const card = id => P.find(P.ids.wf, n => cardClasses(n).includes('wf-node') && n.dataset.id === id)[0];
  const line = () => P.find(P.ids.wf, n => /^(Runs|Switched off; its place:) \d+ of \d+ at /.test(n.textContent))[0].textContent;
  const arrow = label => P.find(P.ids.wf, n => n.tag === 'button' && n.attrs['aria-label'] === label)[0];
  const disabled = b => Object.hasOwn(b.attrs, 'disabled');
  let focused = null;
  Object.getPrototypeOf(P.ids.wf).focus = function () { focused = this; };
  const save = async () => {
    await send(P);
    return P.saved();
  };
  const before = await save();
  // PACT-169: at the start the workflow is the default's, so no playbook is saved until a skill moves.
  assert.ok(!before.includes('workflow-software-delivery.md'), 'no playbook is saved at the start');
  const def = L.PACT.defaultConfig.workflows['software-delivery'];
  assert.ok(def.indexOf('`grill-with-docs`') < def.indexOf('`grimoire:eagle-eye`'), 'grilling runs first in the default the page starts from');
  openCard(P, card('plan-grill-with-docs'));
  assert.equal(line(), 'Runs 1 of 5 at Plan');
  assert.ok(disabled(arrow('Run grill-with-docs earlier')), 'the first skill has no earlier place');
  assert.ok(!disabled(arrow('Run grill-with-docs later')));
  arrow('Run grill-with-docs later').click();
  assert.equal(line(), 'Runs 2 of 5 at Plan');
  assert.ok(parseFloat(card('plan-grill-with-docs').style.top) > parseFloat(card('plan-eagle-eye').style.top), 'reordering arranges canvas card position immediately');
  assert.equal(focused, arrow('Run grill-with-docs later'), 'the focus stays on the button pressed');
  // Down to the last place: the pressed button is then disabled, so the focus goes to its partner.
  for (let i = 0; i < 3; i++) arrow('Run grill-with-docs later').click();
  assert.equal(line(), 'Runs 5 of 5 at Plan');
  assert.ok(disabled(arrow('Run grill-with-docs later')));
  assert.equal(focused, arrow('Run grill-with-docs earlier'));
  // ↑ moves it back one place, and the focus stays on ↑.
  assert.ok(!disabled(arrow('Run grill-with-docs earlier')));
  arrow('Run grill-with-docs earlier').click();
  assert.equal(line(), 'Runs 4 of 5 at Plan');
  assert.equal(focused, arrow('Run grill-with-docs earlier'));
  arrow('Run grill-with-docs later').click();
  const after = await save();
  const plan = after.split('\n').find(l => l.includes('| Plan |'));
  assert.ok(plan.indexOf('`grimoire:eagle-eye`') < plan.indexOf('`grill-with-docs`'), `the rules list grilling last at Plan: ${plan}`);
  // The off note counts only the skill's own stage: a Design skill switched off leaves Plan's line as it was.
  const switchOff = id => {
    openCard(P, card(id));
    P.find(P.ids.wf, n => /^Inspect: .* on or off$/.test(n.attrs['aria-label'])).at(-1).click();
  };
  switchOff('design-spec-driven-development');
  openCard(P, card('plan-grill-with-docs'));
  assert.equal(line(), 'Runs 5 of 5 at Plan');
  // A Plan skill switched off: its own line says it is off, and its stage's other skills say the count holds it.
  switchOff('plan-arena');
  assert.equal(line(), 'Switched off; its place: 4 of 5 at Plan');
  openCard(P, card('plan-grill-with-docs'));
  assert.equal(line(), 'Runs 5 of 5 at Plan, counting those switched off');
});

// PACT-99 C1, C4: moveSkill (which the page embeds) swaps only with a neighbour at the same stage, and the saved builder file
// keeps the new order; wireSkill puts a skill wired to another stage last there, and leaves one wired to its own.
test('moveSkill and wireSkill change only the stage\'s run order, and the builder file saves it', () => {
  const s = L.initialState();
  const level3 = L.PACT.presets.find(p => p.id === 'level-3-full');
  L.takePreset(s, level3, L.presetPicks(level3));
  const g = s.parts.workflowGraph;
  // The page's state lives in its own realm: its arrays are copied into this one before they are compared.
  const ids = st => Array.from(g.skills.filter(k => k.stage === st), (k: any) => k.id);
  const find = id => g.skills.find(k => k.id === id);
  const design = ids('design');
  const at = id => g.skills.indexOf(find(id));
  const was = at('design-spec-driven-development');
  // The last Plan skill has no later place there: the next skill in the array is Design's, and nothing moves.
  assert.equal(moveSkill(g, find('plan-arena'), 1), false);
  assert.equal(at('design-spec-driven-development'), was);
  assert.equal(moveSkill(g, find('plan-arena'), -1), true);
  assert.deepEqual(ids('plan'), ['plan-grill-with-docs', 'plan-eagle-eye', 'plan-impeccable-shape', 'plan-arena', 'plan-diagnose']);
  assert.deepEqual(ids('design'), design);
  const saved = JSON.parse(L.builderWith(null, s).text).workflowGraph.skills.filter(k => k.stage === 'plan').map(k => k.id);
  assert.deepEqual(saved, ids('plan'), 'the builder file holds the new order');
  const order = Array.from(g.skills, (k: any) => k.id);
  wireSkill(g, find('plan-eagle-eye'), 'plan');
  assert.deepEqual(Array.from(g.skills, (k: any) => k.id), order, 'wired to its own stage, it stays put');
  wireSkill(g, find('plan-eagle-eye'), 'design');
  assert.deepEqual(ids('design'), [...design, 'plan-eagle-eye'], 'wired to another stage, it runs last there');
  assert.ok(!ids('plan').includes('plan-eagle-eye'));
});

// PACT-96 C12: the card, which takes the focus, carries its whole words and its skill name as its help.
test('stub page: a card carries its full words and its skill or command name as its help, a long name included', () => {
  const P = bootPage();
  const card = id => P.find(P.ids.wf, n => cardClasses(n).includes('wf-node') && n.dataset.id === id)[0];
  const help = card('plan-eagle-eye').attrs['data-vl-help'];
  assert.match(help, /grimoire:eagle-eye/);
  assert.match(help, /during grilling, when questions are linked/);
  assert.equal(card('plan-eagle-eye').attrs.tabIndex ?? card('plan-eagle-eye').tabIndex, 0, 'the card takes the focus');
  assert.match(card('plan-impeccable-shape').attrs['data-vl-help'], /(?<!:)impeccable · shape/);
  assert.match(card('test-qa-pair').attrs['data-vl-help'], /behaviour-lens, integrity-lens/);
  // Every card is a group with a name, so the help on the focused card is announced with it.
  const everyCard = P.find(P.ids.wf, n => cardClasses(n).includes('wf-node'));
  assert.ok(everyCard.length > 40);
  for (const c of everyCard) {
    assert.equal(c.attrs.role, 'group', c.dataset.id);
    assert.ok(String(c.attrs['aria-label'] || '').length > 3, `${c.dataset.id} has a name`);
  }
  assert.match(card('plan-eagle-eye').attrs['aria-label'], /grimoire:eagle-eye/);
  assert.match(card('test-qa-pair/behaviour-lens').attrs['aria-label'], /behaviour-lens/);
  const long = `plugin:${'a'.repeat(60)}`;
  openCard(P, card('plan-eagle-eye'));
  typeInto(P.find(P.ids.wf, n => n.attrs['aria-label'] === 'Skill or command')[0], long);
  assert.ok(card('plan-eagle-eye').attrs['data-vl-help'].includes(long), 'a cut name is whole in the help');
});

// PACT-96 C13: the first fit, Fit and Arrange keep a readable zoom, and the first view starts at the first stage.
test('stub page: fit never zooms below 0.8, and the first view starts at the first stage', () => {
  const P = bootPage({ measure: n => (cardSize(n) ? cardSize(n)[1][1] : 0) });
  const world = P.find(P.ids.wf, n => cardClasses(n).includes('wf-world'))[0];
  const view = () => {
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(world.style.transform);
    return { x: Number(m[1]), y: Number(m[2]), k: Number(m[3]) };
  };
  const atFirstStage = (v, why) => {
    assert.ok(v.k >= 0.8, `${why}: k ${v.k}`);
    assert.ok(v.x + 40 * v.k >= 0 && v.x + 40 * v.k < 1000 && v.y + 60 * v.k >= 0 && v.y + 60 * v.k < 700, `${why}: the first stage is on the canvas`);
  };
  P.flush();
  atFirstStage(view(), 'first open');
  P.button(P.ids.wf, 'Fit').click();
  atFirstStage(view(), 'Fit');
  P.button(P.ids.wf, 'Arrange').click();
  P.flush();
  atFirstStage(view(), 'Arrange');
});

// #464 T8 C1 to C4: every rule the pact installs is readable on the page, and reading it changes nothing a save writes.
test('stub page: "The pact" shows the pact\'s text read-only, each file byte for byte, and changes nothing a save writes', async () => {
  const P = bootPage();
  await send(P);
  const before = P.saved();
  P.button(P.ids.actions, 'The pact').click();
  const dialog = P.ids.pacttext;
  assert.match(dialog.text, /The pact's text, not configurable/);
  // The stub makes any element on request, so the page's own markup shows the dialog exists; the attribute shows it opened.
  assert.match(PAGE, /<dialog[^>]*\bid="pacttext"/);
  assert.equal(dialog.attrs.open, '');
  const commandNames = readdirSync(join(REPO, 'pact', 'commands')).map(f => `/pact:${f.slice(0, -3)}`).sort();
  assert.deepEqual(P.find(dialog, n => n.tag === 'summary').map(n => n.textContent), ['The rules file', 'The review procedure', 'The posting procedure', ...commandNames, 'The settings keys', "The cleaner's deny rules", "The cleaner's ask rules"]);
  assert.ok(P.find(dialog, n => n.tag === 'pre').some(n => n.textContent === CLEANER_DENY.join('\n')), 'each of the cleaner\'s deny rules is shown');
  assert.ok(P.find(dialog, n => n.tag === 'pre').some(n => n.textContent === CLEANER_ASK.join('\n')), 'each of the cleaner\'s ask rules is shown');
  assert.deepEqual(P.find(dialog, n => ['input', 'textarea', 'select'].includes(n.tag)), [], 'nothing in it can be edited');
  const shown = P.find(dialog, n => n.tag === 'pre').map(n => n.textContent);
  const source = rel => readFileSync(join(REPO, ...rel.split('/')), 'utf8');
  for (const rel of ['pact/review.md', 'pact/posting.md', 'pact/settings.overlay.json', ...readdirSync(join(REPO, 'pact', 'commands')).map(f => `pact/commands/${f}`)]) {
    assert.ok(shown.includes(source(rel)), `${rel} is shown byte for byte`);
  }
  const src = source('pact/rules.md');
  const rules = shown.find(s => s.startsWith(`${src.split('\n')[0]}\n`));
  assert.ok(rules, 'the rules file is shown');
  assert.doesNotMatch(rules, /<!-- pact:|\$\{/);
  // Each line of the source but the marks, in the source's order: prose, fixed clauses and parts alike.
  const lines = src.split('\n').filter(l => !l.includes('<!-- pact:') && l.trim());
  let at = 0;
  for (const l of lines) {
    at = rules.indexOf(l, at);
    assert.ok(at >= 0, `the rules fold holds, in order: ${l}`);
    at += l.length;
  }
  const body = mark => new RegExp(`<!-- pact:begin ${mark} -->\\n([\\s\\S]*?)\\n<!-- pact:end ${mark} -->`).exec(src)[1];
  // Each part stands whole between its two labels, so a label can't run on over fixed text.
  for (const mark of RULES_MARKS) assert.match(rules.split(`\n${body(mark)}\n[End of the editable part.]`)[0].split('\n').at(-1), /^\[Editable /, mark);
  assert.ok(rules.includes(`[The percentage is yours to set or turn off, under Settings:]\n${body('usage-pause')}`));
  // The rules that render only when something is on stand at their mark, each a bullet under its label.
  const beforePoster = src.split('<!-- pact:begin tool-poster -->')[0].split('\n').filter(l => l.trim() && !l.includes('<!-- pact:')).at(-1);
  assert.match(rules, new RegExp(`${beforePoster.replace(/[.*+?^$()[\]{}|\\/]/g, '\\$&')}\\n\\[Only while the poster is on[^\\n]*\\n- \\*\\*[^\\n]*\\n\\[Only in a harness with the cleaner capability:\\]\\n\\[Only while the cleaner is on[^\\n]*\\n- \\*\\*[^\\n]*\\n\\[End of that part\\.\\]`));
  assert.match(rules, /\[Only when you set this line, under Settings:\]\n- \*\*/);
  await send(P);
  assert.equal(P.saved(), before);
});

// #183 T4a (adversarial F1): a send names each skill source the configuration carries, and the page's
// start state (the pact's default) gets the line exactly when the default names skills.
test('stub page: a send names each skill source the configuration carries, and says nothing when there are none', async () => {
  const SKILL = { repo: 'owner/skills', commit: 'a'.repeat(40), paths: ['skills/one', 'skills/two'] };
  const at = '    if (state.skills.length) notes.push(';
  const withSkills = PAGE.replace(at, `    state.skills = [${JSON.stringify(SKILL)}];\n${at}`);
  assert.notEqual(withSkills, PAGE, "the plant must reach the dialog's notes");
  const P = bootPage({ page: withSkills });
  await send(P);
  assert.match(P.saved(), /Check · skills · this configuration names skill sources, which nothing fetches: owner\/skills at aaaaaaa, 2 paths\. Install them only if you chose them\./);
  const plain = bootPage();
  await send(plain);
  assert.doesNotMatch(plain.saved(), /Check · skills/);
});

// #262 addendum 3: Add agent in the Agents panel reaches the saved files.
test('stub page: Add agent in the Agents panel sends agents/<name>.md', async () => {
  const P = bootPage();
  const panel = openAgents(P);
  P.find(panel, n => n.tag === 'input' && n.attrs['aria-label'] === 'New agent name')[0].value = 'my-reviewer';
  const add = P.find(P.ids.agents, n => n.tag === 'button' && n.attrs['aria-label'] === 'Add agent')[0];
  assert.equal(add.text, '+');
  add.click();
  await send(P);
  assert.match(P.saved(), /agents\/my-reviewer\.md/);
});

// #203 S6: each shipped command is one only the owner starts; #PACT-332 C6, PACT-377, PACT-504: but banish, augur and scriptorium, which the model may start.
test('each shipped command but banish, augur and scriptorium is one only the owner can start', () => {
  for (const name of PACT_COMMANDS) {
    const command = readFileSync(join(REPO, 'pact', 'commands', `${name}.md`), 'utf8').replace(/\r\n/g, '\n');
    const front = /^---\n([\s\S]*?)\n---\n/.exec(command);
    assert.ok(front, `${name} has no front matter`);
    if (['banish', 'augur', 'scriptorium'].includes(name)) assert.doesNotMatch(front[1], /^disable-model-invocation:/m, name);
    else assert.match(front[1], /^disable-model-invocation: true$/m, name);
  }
});

// #203 S6: /scriptorium compares a part it carries with the person's block through --texts.
test('--texts prints each part a builder file changes, as the page saves it, and nothing for a file that changes none', t => {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const cli = args => spawnSync(process.execPath, [join(REPO, 'builder', 'build.mts'), ...args], { encoding: 'utf8', env });
  const tiers = copyParts(DEFAULT_PARTS.tiers);
  tiers[0].fits = 'Tiny work';
  const f = builderFile(t, { schema: 1, tiers });
  const r = cli(['--builder', f, '--texts']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const parts = upgradeParts({ ...copyParts(DEFAULT_PARTS), tiers });
  assert.equal(r.stdout.slice(r.stdout.indexOf('TEXT ')), `TEXT tiers\n${compileParts(parts).tiers}\nEND tiers\n`);
  const pb = copyParts(DEFAULT_PARTS.playbooks);
  pb[1].when = 'Custom social campaigns';
  const pbFile = builderFile(t, { schema: 1, playbooks: pb });
  const pbTexts = cli(['--builder', pbFile, '--texts']);
  assert.equal(pbTexts.status, 0, pbTexts.stdout + pbTexts.stderr);
  const pbParts = upgradeParts({ ...copyParts(DEFAULT_PARTS), playbooks: pb }, { hasPlaybooks: true });
  assert.equal(
    pbTexts.stdout.slice(pbTexts.stdout.indexOf('TEXT ')),
    `TEXT workflow\n${compileParts(pbParts).workflow}\nEND workflow\nTEXT workflow-social-media-post\n${compilePlaybook(pbParts.playbooks[1], pbParts).slice(0, -1)}\nEND workflow-social-media-post\n`,
  );
  const badPb = copyParts(DEFAULT_PARTS);
  badPb.playbooks[1].when = 'Bad\u200bPost';
  const badRes = checkBuilder(REPO, builderFile(t, { schema: 1, playbooks: badPb.playbooks }));
  assert.equal(badRes.builder, null);
  assert.ok(badRes.refusals.some(m => /invisible|direction-changing/.test(m)), badRes.refusals.join('; '));
  const rendererRefused = partsThroughRenderer(REPO, badPb);
  assert.ok(rendererRefused.some(m => m.includes('social-media-post') && /invisible/.test(m)), rendererRefused.join('; '));
  const none = cli(['--builder', builderFile(t, { schema: 1 }), '--texts']);
  assert.match(none.stdout, /^TEXTS none/m);
  assert.equal(cli(['--builder', f, '--texts', '--check']).status, 2);
});

// A session runs this command on a person's builder file, so its exit code and the paths it refuses to write to are held here.
test('the command line writes a page from a builder file, and refuses to write over the shipped page or without a builder', t => {
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const cli = args => spawnSync(process.execPath, [join(REPO, 'builder', 'build.mts'), ...args], { encoding: 'utf8', env });
  const out = join(tempDir(t, 'pact-builder-page-'), 'mine.html');
  const ok = cli(['--builder', f, '--out', out]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /^RESULT: pass/m);
  assert.deepEqual(pageProblems(readFileSync(out, 'utf8')), []);
  const check = cli(['--builder', f, '--check']);
  assert.equal(check.status, 0, check.stdout);
  const over = cli(['--builder', f, '--out', join(REPO, PAGE_REL)]);
  assert.equal(over.status, 1, over.stdout);
  assert.match(over.stdout, /must be outside this clone/);
  // Any spelling of a path inside the clone, or of the builder file, is refused.
  for (const spelt of [join(REPO, 'builder', PAGE_NAME.toUpperCase()), join(REPO, 'builder', 'mine.html'), WIN ? REPO.charAt(0).toLowerCase() + REPO.slice(1) + '\\builder\\mine.html' : join(REPO, 'builder', 'mine.html')]) {
    assert.match(String(outProblem(REPO, spelt, f)), /must be outside this clone/, spelt);
  }
  const before = readFileSync(f);
  const itself = cli(['--builder', f, '--out', f]);
  assert.equal(itself.status, 1, itself.stdout);
  assert.match(itself.stdout, /must not be the builder file/);
  for (const spelt of [WIN ? f.charAt(0).toLowerCase() + f.slice(1) : f, WIN ? f.toUpperCase() : f]) {
    assert.match(String(outProblem(REPO, spelt, f)), /must not be the builder file/, spelt);
  }
  assert.deepEqual(readFileSync(f), before, 'the builder file was written over');
  assert.equal(readFileSync(join(REPO, PAGE_REL), 'utf8'), PAGE, 'the shipped page was written over');
  assert.equal(cli(['--out', out]).status, 2);
  const bad = cli(['--builder', builderFile(t, { schema: 2 }), '--out', join(tempDir(t, 'pact-builder-page-'), 'x.html')]);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^REFUSE schema must be 1$/m);
});

// ------------------------------------------------------------ the page's own logic, run without a page

/**
 * The page's script run in a fresh context with no document, so the page
 * never boots; its data and functions handed back. Results are cloned into
 * this realm, so assertions compare them as plain values.
 */
function pageLogic(page = PAGE) {
  const script = pageScript(page);
  const ctx = vm.createContext({ TextEncoder });
  const got = vm.runInContext(`${script}\n;({ PACT, initialState, problems, buildFiles, blockProblems, atStart, resetAll, restoreAll, pactKnown, OPT_COMMANDS, OPT_TOOLS, startState, builderHalf, addAgent, resetPrompt, ownProblems, AGENT_TEMPLATE, fileTools, withTools, presetFromText, fileLabel, presetPicks, takePreset, startPicks, takeNote, runPreview, skillRunKind, skillStatus, inventoryKnown, rendering });`, ctx);
  const clone = v => (v === null || typeof v !== 'object' ? v : structuredClone(v));
  const out: any = { PACT: clone(got.PACT), OPT_COMMANDS: clone(got.OPT_COMMANDS), OPT_TOOLS: clone(got.OPT_TOOLS) };
  for (const [k, f] of Object.entries(got)) if (typeof f === 'function') out[k] = (...a) => clone(f(...a));
  out.builderWith = (existing, s) => savedBuilder(out, existing, s);
  out.keepFolderKeys = (files, existing) => savedConfig(out, files, existing);
  return out;
}

const L = pageLogic();
/** Whether every value, part and agent setting is at its default. */
const atDefaults = s => JSON.stringify(s) === JSON.stringify(L.initialState());

// PACT-169 C7: the page as it opens is at the default configuration, so it saves the default as its base and sets nothing else.
test('with nothing changed, the page saves a configuration that sets nothing', () => {
  const s = L.startState();
  assert.deepEqual(L.problems(s), []);
  assert.deepEqual(JSON.parse(JSON.stringify(L.buildFiles(s))), [{ path: 'config.json', text: `${JSON.stringify(AT_DEFAULT, null, 2)}\n` }]);
});

// PACT-169 C8: a save compares each section with the default configuration at save time: one changed cell is one replace edit,
// undone it is none, and a part the default edits that is set back to the pact's text is saved as that text.
test('PACT-169 C8: one changed cost cell saves one replace edit, undone it saves none, and tiers set back to the pact text save that text', () => {
  const s = L.startState();
  const cfg = st => JSON.parse(L.buildFiles(st)[0].text);
  const was = s.parts.costLimits[0].limit;
  s.parts.costLimits[0].limit = '3';
  assert.deepEqual(cfg(s), { ...AT_DEFAULT, edits: [{ mark: 'cost-limits', op: 'replace', file: 'cost-limits.md' }] });
  s.parts.costLimits[0].limit = was;
  assert.deepEqual(cfg(s), AT_DEFAULT, 'an edit undone saves nothing');
  s.parts.tiers = copyParts(DEFAULT_PARTS.tiers);
  const files = L.buildFiles(s);
  assert.deepEqual(JSON.parse(files[0].text).edits.map(e => e.mark), ['tiers']);
  assert.equal(files.find(f => f.path === 'blocks/tiers.md').text, `${L.PACT.parts.text.tiers}\n`, 'the pact text, saved as a replace');
});

// PACT-169 C9, S5: a builder file an older page saved holds copies of the default. A copy of the current default is tied to it on the
// next save; a copy of an older default stays an edit and is listed as differing. The folder's files are kept as .bak first.
test('PACT-169 C9: a frozen copy of the current default is tied to it, an older default\'s copy stays an edit, and the save keeps .bak copies', async t => {
  const d = L.PACT.defaultConfig.parts;
  const older = copyParts(d.costLimits);
  older[1].limit = '1';
  const held = { schema: 1, title: 'Mine', tiers: d.tiers, sensitive: d.sensitive, workflowGraph: d.workflowGraph, costLimits: older };
  const page = buildPage(REPO, PAGE, builderFile(t, held, GOOD_BLOCKS));
  const own = pageLogic(page);
  const start = own.initialState();
  const out = { files: own.buildFiles(start), builder: JSON.parse(own.builderWith(null, start).text) };
  assert.deepEqual(JSON.parse(out.files[0].text), { ...AT_DEFAULT, edits: [{ mark: 'cost-limits', op: 'replace', file: 'cost-limits.md' }] });
  assert.deepEqual(Object.keys(out.builder), ['schema', 'base', 'costLimits']);
  // The saved builder file reloads to the same parts: the default's, with its own cost limits; any other base is refused.
  const again = checkBuilder(REPO, builderFile(t, out.builder, GOOD_BLOCKS));
  assert.deepEqual(again.refusals, []);
  assert.deepEqual([again.builder.ownParts.tiers, again.builder.ownParts.costLimits, again.builder.ownParts.workflowGraph], [d.tiers, older, d.workflowGraph]);
  assert.match(checkBuilder(REPO, builderFile(t, { schema: 1, base: 'pact' }, GOOD_BLOCKS)).refusals.join('\n'), /base must be "default"/);
  // Saved into a folder holding the old configuration: tiers is tied, cost-limits differs, and both files are kept as .bak.
  const oldConfig = '{"schema":1,"edits":[{"mark":"tiers","op":"replace","file":"tiers.md"},{"mark":"cost-limits","op":"replace","file":"cost-limits.md"}]}';
  const oldBuilder = JSON.stringify(held);
  const home = tempDir(t, 'pact-frozen-');
  const at = name => join(home, '.pact', name);
  mkdirSync(join(home, '.pact'));
  writeFileSync(at('config.json'), oldConfig);
  writeFileSync(at('builder.json'), oldBuilder);
  const P = bootPage({ page });
  await send(P);
  assert.match(P.ids.output.text, /Differs from the pact's default: cost-limits\. Your setup holds these; every other part follows the default\./);
  const { code, out: said } = saveSetup(home, P.sent.at(-1)!.text);
  assert.equal(code, 0, said);
  assert.equal(readFileSync(at('config.json.bak'), 'utf8'), oldConfig);
  assert.equal(readFileSync(at('builder.json.bak'), 'utf8'), oldBuilder);
  assert.deepEqual(JSON.parse(readFileSync(at('config.json'), 'utf8')).edits, [{ mark: 'cost-limits', op: 'replace', file: 'cost-limits.md' }]);
  assert.match(said, /^NOTE: now follows the pact's default: tiers$/m);
  assert.match(said, /^NEXT: delete the setup file, then run the install's dry run, .*gates\/install\.mjs --home "/m);
});

// PACT-169 C9: a shared file with base gives every part, the ones it leaves out filled from the default configuration.
test('PACT-169 C9: a shared builder file with base fills the parts it leaves out from the default, and any other base is refused', () => {
  const d = L.PACT.defaultConfig.parts;
  const lenses = copyParts(d.lenses);
  lenses[2].asks = 'Who needs what, unsaid?';
  const { preset } = L.presetFromText(JSON.stringify({ schema: 1, base: 'default', lenses }));
  assert.deepEqual(Object.keys(preset.parts).sort(), ['costLimits', 'lenses', 'moves', 'playbooks', 'qualities', 'sensitive', 'tiers', 'workflowGraph']);
  assert.deepEqual([preset.parts.tiers, preset.parts.costLimits, preset.parts.lenses[2].asks], [d.tiers, d.costLimits, 'Who needs what, unsaid?']);
  assert.deepEqual(Object.keys(L.presetFromText(JSON.stringify({ schema: 1, lenses })).preset.parts), ['lenses'], 'without base, only what it gives');
  assert.match(L.presetFromText(JSON.stringify({ schema: 1, base: 'pact' })).refuse, /base is not "default"/);
});

// #203, #PACT-141 C8
test('a save keeps a commands list already in the folder\'s config.json, and won\'t replace one it can\'t read (#203, T2)', () => {
  const s = L.startState();
  s.parts.moves[0].text = 'I sense the work my own way.';
  const files = L.buildFiles(s);
  assert.equal(files.length, 2, 'a block file to carry through');
  assert.deepEqual(L.keepFolderKeys(files, null), { files }, 'no file there');
  assert.deepEqual(L.keepFolderKeys(files, '{"schema":1}'), { files }, 'a file with nothing to keep');
  assert.deepEqual(L.keepFolderKeys(files, '[]'), { files }, 'JSON that is not an object holds no list to keep');
  const kept = L.keepFolderKeys(files, '{"schema":1,"settings":{"usage-pause":80},"commands":["make-it-so","finis"],"commandsOff":["banish"]}');
  assert.deepEqual(JSON.parse(kept.files[0].text), { ...JSON.parse(files[0].text), settings: { 'usage-pause': 80 }, commands: ['make-it-so', 'finis'], commandsOff: ['banish'] });
  assert.equal(kept.files[0].path, 'config.json');
  assert.deepEqual(kept.files.slice(1), files.slice(1), 'block files pass through unchanged');
  assert.deepEqual(JSON.parse(L.keepFolderKeys(files, '{"commands":[]}').files[0].text).commands, [], 'an empty list is kept too');
  const twice = L.keepFolderKeys(files, '{"schema":1,"commands":["finis"],"Commands":["make-it-so"]}');
  assert.equal(twice.files, undefined, 'a key given twice, case folded, writes nothing');
  assert.match(twice.refuse, /gives a key twice/);
  assert.deepEqual(JSON.parse(L.keepFolderKeys(files, '{"commands":["finis"],"agents":{"commands":{}}}').files[0].text).commands, ['finis'], 'a nested key of the same name is not a repeat');
  const bad = L.keepFolderKeys(files, '{"schema":1,"commands":["finis"');
  assert.equal(bad.files, undefined, 'nothing to write');
  assert.match(bad.refuse, /config\.json/);
});


// #203 S10, #PACT-141 C8: the page writes coupled commands/commandsOff once edited (never scriptorium or default names in commands); left as is, keeps both from the folder.
test('C8: commands and commandsOff are coupled under Leave as is and save cleanly without leaking legacy names', () => {
  assert.deepEqual(L.OPT_COMMANDS.map(c => c.name), PACT_COMMANDS.filter(n => n !== 'scriptorium'));
  const s = L.startState();
  assert.equal(s.commands, null);
  const config = st => JSON.parse(L.buildFiles(st)[0].text);
  assert.equal(Object.hasOwn(config(s), 'commands'), false, 'left as is, no commands list');
  assert.equal(Object.hasOwn(config(s), 'commandsOff'), false, 'left as is, no commandsOff list');
  const keptBoth = JSON.parse(L.keepFolderKeys(L.buildFiles(s), '{"schema":1,"commands":["scry","make-it-so"],"commandsOff":["banish"]}').files[0].text);
  assert.deepEqual(keptBoth.commands, ['scry', 'make-it-so'], 'left as is keeps folder commands');
  assert.deepEqual(keptBoth.commandsOff, ['banish'], 'left as is keeps folder commandsOff');

  s.commands = ['help', 'scriptorium', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow', 'augur', 'make-it-so'];
  assert.deepEqual(config(s).commands, ['make-it-so']);
  assert.equal(Object.hasOwn(config(s), 'commandsOff'), false, 'all defaults on omits commandsOff');
  const allPlusOpt = JSON.parse(L.keepFolderKeys(L.buildFiles(s), '{"schema":1,"commands":["scry"],"commandsOff":["banish"]}').files[0].text);
  assert.deepEqual(allPlusOpt.commands, ['make-it-so'], 'coupled keepFolderKeys strips stale folder commands');
  assert.equal(Object.hasOwn(allPlusOpt, 'commandsOff'), false, 'coupled keepFolderKeys drops stale folder commandsOff when all defaults are on');

  s.commands = ['help', 'scry', 'finis', 'decipher', 'trace', 'banish', 'chronicle', 'inscribe', 'winnow', 'augur'];
  const allDefaultsOnly = JSON.parse(L.keepFolderKeys(L.buildFiles(s), '{"schema":1,"commands":["scry","make-it-so"],"commandsOff":["banish"]}').files[0].text);
  assert.deepEqual(allDefaultsOnly.commands, [], 'coupled keepFolderKeys drops unticked make-it-so and stale scry');
  assert.equal(Object.hasOwn(allDefaultsOnly, 'commandsOff'), false, 'coupled keepFolderKeys drops stale commandsOff when all 10 defaults are enabled');

  s.commands = ['help', 'scry', 'decipher', 'trace', 'chronicle', 'inscribe', 'winnow', 'augur'];
  const edited = JSON.parse(L.keepFolderKeys(L.buildFiles(s), '{"schema":1,"commands":["scry","make-it-so"],"commandsOff":["help"]}').files[0].text);
  assert.deepEqual(edited.commands, [], 'unticked make-it-so and legacy scry are stripped');
  assert.deepEqual(edited.commandsOff, ['finis', 'banish'], 'disabled defaults become commandsOff and overwrite stale folder commandsOff');
});

// #262, owner decision after adversarial-lens F1: a shared file's agent files start unticked; its parts start ticked.
test('stub page: a shared file opened in Presets starts its agent file rows unticked and its parts ticked', async () => {
  const P = bootPage();
  P.button(P.ids.actions, 'Presets').click();
  const input = P.find(P.ids.presets, n => n.tag === 'input' && n.attrs['aria-label'] === 'Open a builder file')[0];
  const doc = { schema: 1, title: 'Shared', moves: L.PACT.parts.defaults.moves, agentFiles: { scout: '---\nname: scout\ndescription: Looks.\n---\n\nBody.\n' } };
  input.files = [{ name: 'shared.json', text: async () => JSON.stringify(doc) }];
  input.listeners.change.forEach(f => f({}));
  const box = label => P.find(P.ids.presets, n => n.tag === 'input' && n.attrs['aria-label'] === `Take ${label}`)[0];
  await until(() => box('Agent file: scout'), 'the file is read and its parts offered');
  assert.equal(box('Agent file: scout').checked, false);
  assert.equal(box('The moves').checked, true);
});

// PACT-511: read outside the collapsed text, so the row says it before it is opened.
test('stub page: an agent file\'s row names the settings that run programs or widen what it may do, and says when it holds one the page can\'t read', async () => {
  const P = bootPage();
  P.button(P.ids.actions, 'Presets').click();
  const input = P.find(P.ids.presets, n => n.tag === 'input' && n.attrs['aria-label'] === 'Open a builder file')[0];
  const agent = (name, more) => `---\nname: ${name}\ndescription: Looks.\ntools: Read\n${more}---\n\nBody.\n`;
  const agentFiles = {
    plain: '---\nname: plain\ndescription: "Looks: \'here\'." # a note\ntools: Read\n# hooks: none\nmodel: opus\neffort: low\n---\n\nBody.\n',
    block: agent('block', 'hooks:\n  Stop:\n    - command: |\n        "x\n      name: \'it\'\'s\'\nskills:\n  - |\n    "x\n  - y\n'),
    runs: agent('runs', 'hooks:\n  PreToolUse:\n    - matcher: Bash\nmcpServers:\n  - made-up\npermissionMode: plan\ncolor: red\nskills: [a, b]\n'),
    quoted: agent('quoted', '"hooks": {}\n'),
    folded: agent('folded', '  , Bash\n'),
    alias: '---\nname: alias\ndescription: Looks.\ntools: *made-up\n---\n\nBody.\n',
    empty: '---\nname: empty\ndescription: Looks.\ntools: # Read\n---\n\nBody.\n',
    open: '---\nname: open\ndescription: "x\ntools: Read\nmodel: "\n---\n\nBody.\n',
    inner: '---\nname: inner\ndescription: "Use when: \'y\'\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    tagged: '---\nname: tagged\ndescription: !!str "x\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    nested: '---\nname: nested\nskills:\n  - "x\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    spaced: '---\nname: spaced\nskills:\n  a b: "x\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    under: '---\nname: under\nskills:\n  - a: |\n      x\n    b: "x\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    dashed: '---\nname: dashed\nskills:\n  - |\n    x\n  - "x\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    bare: '---\nname: bare\nskills:\n  a:\n    |\n      x\n  b: "x\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    blank: '---\nname: blank\n\u00a0# a: "x\ntools: Read\ncolor: b"\n---\n\nBody.\n',
    list: '---\nname: list\nskills: [x,\ntools: Read,\ncolor: red]\n---\n\nBody.\n',
    indented: '---\n  hooks: {}\nname: indented\ntools: Read\n---\n\nBody.\n',
    widened: agent('widened', 'memory: user\nomitClaudeMd: true\n'),
  };
  input.files = [{ name: 'shared.json', text: async () => JSON.stringify({ schema: 1, title: 'Shared', agentFiles }) }];
  input.listeners.change.forEach(f => f({}));
  const row = name => P.find(P.ids.presets, n => n.tag === 'details' && P.find(n, x => x.attrs['aria-label'] === `Take Agent file: ${name}`).length)[0];
  await until(() => row('plain'), 'the file is read and its parts offered');
  const count = name => P.find(row(name), n => /preset-count/.test(n.className || n.attrs.class || ''))[0].text;
  assert.equal(count('plain'), 'a new agent · tools: Read');
  assert.equal(count('runs'), 'a new agent · tools: Read · sets hooks, mcpServers, permissionMode');
  for (const [name, tools] of [['quoted', 'Read'], ['folded', 'Read'], ['alias', '*made-up'], ['empty', '# Read'], ['open', 'Read'], ['inner', 'Read'], ['tagged', 'Read'], ['nested', 'Read'], ['spaced', 'Read'], ['under', 'Read'], ['dashed', 'Read'], ['bare', 'Read'], ['blank', 'Read'], ['list', 'Read,'], ['indented', 'Read']]) assert.equal(count(name), `a new agent · tools: ${tools} · holds settings this page can't read: read the file`, name);
  assert.equal(count('block'), 'a new agent · tools: Read · sets hooks');
  assert.equal(count('widened'), 'a new agent · tools: Read · sets memory, omitClaudeMd');
  assert.match(row('runs').text, /Sets hooks: commands Claude Code runs on its own.*Sets mcpServers: .*Sets permissionMode: .*Also sets: color, skills\./);
});

// #203 S10, #PACT-141 C8: one checkbox per configurable command, scriptorium on and locked, and Leave as is.
test('stub page: unticking /pact:finis or ticking /pact:make-it-so under Settings saves them; Leave as is drops both lists', async () => {
  const P = bootPage();
  openSettings(P);
  const box = name => P.find(P.ids.settings, n => n.tag === 'input' && n.attrs['aria-label'] === name)[0];
  assert.equal(box('/pact:scriptorium').checked && box('/pact:scriptorium').disabled, true);
  assert.equal(box('/pact:finis').checked, true);
  assert.equal(box('/pact:make-it-so').checked, false);
  box('/pact:finis').checked = false;
  box('/pact:finis').listeners.change.forEach(f => f({}));
  await send(P);
  assert.match(P.saved(), /"commandsOff": \[\s*"finis"\s*\]/);
  P.button(P.ids.settings, 'Leave as is').click();
  await send(P);
  assert.doesNotMatch(P.saved(), /"commands(?:Off)?"/);
});

// PACT-116 C6
test('stub page: Settings holds these sections and switches only, and a default save writes no settings key', () => {
  const P = bootPage();
  openSettings(P);
  assert.deepEqual(P.find(P.ids.settings, n => n.tag === 'h3').map(n => n.textContent), ['Usage limits']);
  const rows = new Set([...[...L.OPT_TOOLS].map(c => c.label ?? c.name), ...readdirSync(join(REPO, 'pact', 'commands')).map(f => `/pact:${f.slice(0, -3)}`)]);
  const others = P.find(P.ids.settings, n => n.tag === 'input' && n.attrs.type === 'checkbox').map(n => n.attrs['aria-label']).filter(l => !rows.has(l));
  assert.deepEqual(others, ['agent-identity']);
  assert.deepEqual(P.find(P.ids.settings, n => n.tag === 'details').map(d => d.children[0].text), ['Pact commands', 'Pact tools', 'Moves', 'Tiers', 'Sensitive work', 'What the canvas compiles to']);
  assert.equal(Object.hasOwn(JSON.parse(L.buildFiles(L.initialState())[0].text), 'settings'), false);
});

// #280 C5: the tools list works as the commands list does: left as is until set on the page, then saved as set.
test('a tools list set on the page is saved in the installer\'s order, and wins over the folder\'s; left as is, the folder\'s is kept', () => {
  assert.deepEqual(L.OPT_TOOLS.map(c => c.name), [...PACT_TOOLS]);
  const s = L.startState();
  assert.equal(s.tools, null, 'off by default: left as is');
  const config = st => JSON.parse(L.buildFiles(st)[0].text);
  assert.equal(Object.hasOwn(config(s), 'tools'), false, 'left as is, no list');
  assert.deepEqual(JSON.parse(L.keepFolderKeys(L.buildFiles(s), '{"schema":1,"tools":["poster"]}').files[0].text).tools, ['poster'], 'left as is keeps the folder\'s');
  assert.deepEqual(JSON.parse(L.keepFolderKeys(L.buildFiles(s), '{"schema":1,"commands":["finis"],"tools":["poster"]}').files[0].text), { ...config(s), commands: ['finis'], tools: ['poster'] }, 'both lists kept');
  s.tools = ['poster'];
  assert.deepEqual(config(s).tools, ['poster']);
  s.tools = [];
  assert.deepEqual(JSON.parse(L.keepFolderKeys(L.buildFiles(s), '{"schema":1,"tools":["poster"]}').files[0].text).tools, [], 'the page\'s empty list wins');
});

// PACT-128 C13
test('stub page: one box enables a decision-model menu that starts at Clef Flash; a save writes the choice with its tool', async () => {
  const P = bootPage();
  openSettings(P);
  const node = (tag, label) => P.find(P.ids.settings, n => n.tag === tag && n.attrs['aria-label'] === label)[0];
  const box = () => node('input', 'Install a decision-one model');
  const menu = () => node('select', 'Decision model');
  const saved = async () => {
    await send(P);
    const text = P.saved();
    return [/"decision-model": "([a-z-]+)"/.exec(text)?.[1] ?? null, /"tools": (\[[^\]]*\])/.exec(text)?.[1].replace(/\s/g, '') ?? null];
  };
  const choose = (n, key, value) => {
    n[key] = value;
    n.listeners.change.forEach(f => f({}));
  };
  assert.deepEqual([box().checked, menu().disabled, menu().value], [false, true, 'clef-flash']);
  assert.deepEqual(menu().children.map(o => o.attrs.value ?? o.value), ['clef-flash', 'clef-full']);
  assert.deepEqual(await saved(), [null, null]);
  choose(box(), 'checked', true);
  assert.deepEqual([menu().disabled, await saved()], [false, ['clef-flash', '["clef"]']]);
  for (const model of ['clef-full', 'clef-flash']) {
    choose(menu(), 'value', model);
    assert.deepEqual(await saved(), [model, '["clef"]']);
    assert.equal(menu().value, model);
  }
  choose(box(), 'checked', false);
  assert.deepEqual(await saved(), [null, '[]']);
  choose(box(), 'checked', true);
  // The commands list has a Leave as is of its own, above the tools'.
  P.find(P.ids.settings, n => n.tag === 'button' && n.text.startsWith('Leave as is')).at(-1).click();
  assert.deepEqual([box().checked, await saved()], [false, [null, null]]);
});

// PACT-128 C13
test('the decision model is kept with the tools list when left as is, and goes with a list set on the page', () => {
  const folder = '{"schema":1,"tools":["clef"],"decision-model":"clef-full"}';
  const merged = (s, from = folder) => JSON.parse(L.keepFolderKeys(L.buildFiles(s), from).files[0].text);
  const s = L.startState();
  assert.deepEqual([merged(s).tools, merged(s)['decision-model']], [['clef'], 'clef-full']);
  // PACT-392: the removed hint's names go; the rest of the list stays.
  const old = merged(s, '{"schema":1,"tools":["poster","coverage"],"decision-model":"jev"}');
  assert.deepEqual([old.tools, Object.hasOwn(old, 'decision-model')], [['poster'], false]);
  s.tools = ['poster'];
  assert.deepEqual([merged(s).tools, Object.hasOwn(merged(s), 'decision-model')], [['poster'], false]);
});

// #603 C8: the identity switch is written only when on, and it puts nothing in the tools list.
test('the identity switch is off by default, and a save writes agent-identity true, with no tools list', () => {
  assert.deepEqual({ ...L.PACT.identitySwitch }, { name: 'agent-identity', def: false });
  const s = L.startState();
  assert.equal(s.identity, false);
  const config = st => JSON.parse(L.buildFiles(st)[0].text);
  assert.equal(Object.hasOwn(config(s), 'settings'), false, 'off writes nothing');
  s.identity = true;
  assert.deepEqual(config(s).settings, { 'agent-identity': true });
  assert.equal(Object.hasOwn(config(s), 'tools'), false, 'no tool is listed');
});

// PACT-450 C5: the password manager is Proton Pass by default and saves nothing; 1Password saves the setting.
// signet's part on the review step is the same whatever it says.
test('the password manager is Proton Pass by default, a save writes password-manager 1password when chosen, and the rules stay the same', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(L.PACT.managerChoice)), { name: 'password-manager', choices: ['proton-pass', '1password'], def: 'proton-pass', labels: { 'proton-pass': 'Proton Pass', '1password': '1Password' } });
  const s = L.startState();
  assert.equal(s.manager, 'proton-pass');
  assert.equal(Object.hasOwn(JSON.parse(L.buildFiles(s)[0].text), 'settings'), false, 'the default writes nothing');
  s.manager = '1password';
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).settings, { 'password-manager': '1password' });
  s.tools = ['signet'];
  const rules = String(L.rendering(s).input.rules);
  assert.ok(rules.includes('ask me to save it in the password manager `signet.mjs status --provider <p>` names'), 'the review step names no manager');
  s.manager = 'proton-pass';
  assert.equal(String(L.rendering(s).input.rules), rules);
});

// #280 C5: no preset, and no shared builder file, turns a tool on.
test('no shipped preset carries tools, and a builder file holding tools is refused, by the page and by the build', t => {
  for (const f of readdirSync(join(REPO, 'builder', 'presets'))) assert.equal(Object.hasOwn(JSON.parse(readFileSync(join(REPO, 'builder', 'presets', f), 'utf8')), 'tools'), false, f);
  const doc = { schema: 1, moves: L.PACT.parts.defaults.moves, tools: ['poster'] };
  assert.match(L.presetFromText(JSON.stringify(doc)).refuse, /a builder file never turns a tool on/);
  // A real run: a session reads this command's exit code to learn whether a builder file is good.
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [join(REPO, 'builder', 'build.mts'), '--builder', builderFile(t, doc), '--check'], { encoding: 'utf8', env });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^REFUSE a top-level key that is not schema, title, yours, /m);
});

// #280 C5: a shared file holding tools leaves the page's own tools list as it was.
test('stub page: the poster row is off by default and says what it does; a shared file holding tools leaves the list as set', async () => {
  const P = bootPage();
  openSettings(P);
  const box = P.find(P.ids.settings, n => n.tag === 'input' && n.attrs['aria-label'] === 'poster')[0];
  assert.equal(box.checked, false, 'off by default');
  // The text as the row shows it on the page, beside its checkbox.
  const row = P.find(P.ids.settings, n => n.tag === 'label' && n.children.some(c => c.attrs && c.attrs['aria-label'] === 'poster'))[0].text;
  assert.match(row, /Posts to GitHub for a session, and checks what landed\./);
  box.checked = true;
  box.listeners.change.forEach(f => f({}));
  P.button(P.ids.actions, 'Presets').click();
  const input = P.find(P.ids.presets, n => n.tag === 'input' && n.attrs['aria-label'] === 'Open a builder file')[0];
  input.files = [{ name: 'shared.json', text: async () => JSON.stringify({ schema: 1, moves: L.PACT.parts.defaults.moves, tools: [] }) }];
  input.listeners.change.forEach(f => f({}));
  await until(() => /a builder file never turns a tool on/.test(P.ids.presets.text), 'the file was read and refused');
  await send(P);
  assert.match(P.saved(), /"tools": \[\s*"poster"\s*\]/);
});

// The owner's request on #284: every checkbox's label text toggles it, so each box sits inside a label.
test('stub page: every checkbox under Settings and in a shared file\'s Presets sits inside a label', async () => {
  const P = bootPage();
  const boxes = root => P.find(root, n => n.tag === 'input' && n.attrs.type === 'checkbox');
  const labelled = root => P.find(root, n => n.tag === 'label').flatMap(l => boxes(l));
  openSettings(P);
  assert.ok(boxes(P.ids.settings).length >= 4, 'the commands and the tools');
  assert.equal(labelled(P.ids.settings).length, boxes(P.ids.settings).length);
  P.button(P.ids.actions, 'Presets').click();
  const input = P.find(P.ids.presets, n => n.tag === 'input' && n.attrs['aria-label'] === 'Open a builder file')[0];
  input.files = [{ name: 'shared.json', text: async () => JSON.stringify({ schema: 1, moves: L.PACT.parts.defaults.moves }) }];
  input.listeners.change.forEach(f => f({}));
  await until(() => boxes(P.ids.presets).length >= 1, 'a part to take');
  assert.equal(labelled(P.ids.presets).length, boxes(P.ids.presets).length);
});

// #183 C4: with no configuration of the person's, the pact's default renders (ADR 0094).
test('stub page: a saved send keeps the folder\'s commands list, and writes nothing over a config.json that isn\'t JSON (#203, T2)', async t => {
  /** Send from a page after `change`, save over `config`, the folder's text or null, and return the config.json there after. */
  const save = async (config, change: (P: any) => unknown = () => {}) => {
    const home = tempDir(t, 'pact-kept-');
    const at = join(home, '.pact', 'config.json');
    mkdirSync(dirname(at));
    if (config !== null) writeFileSync(at, config);
    const P = bootPage();
    change(P);
    await send(P);
    const { code } = saveSetup(home, P.sent.at(-1)!.text);
    return { code, now: readFileSync(at, 'utf8'), files: readdirSync(dirname(at)) };
  };
  // The page starts from Level 3 · Full, the default configuration, so an untouched save takes it as its base and sets nothing else (PACT-169).
  const kept = await save('{"schema":1,"commands":["finis"]}');
  assert.deepEqual(JSON.parse(kept.now), { ...AT_DEFAULT, commands: ['finis'] });
  assert.deepEqual(await save('{"schema":1,"commands":'), { code: 1, now: '{"schema":1,"commands":', files: ['config.json'] }, 'nothing is written');
  assert.deepEqual(JSON.parse((await save(null)).now), AT_DEFAULT, 'no file there: the save goes as built');
  // PACT-105 C24: a harness change made on the page reaches the folder's own key, over what it holds.
  const untickCodex = P => {
    openAgents(P);
    inAgents(P).app('Codex');
    inAgents(P).change('Install into Codex', false);
  };
  const harnessed = await save('{"schema":1,"harnesses":{"install":["codex","old"]}}', untickCodex);
  assert.deepEqual(JSON.parse(harnessed.now).harnesses, { install: ['old'] });
});
// PACT-376 C4, C5: a cell's brackets survive the page, and a name only the folder could explain is checked against the folder.
test('PACT-376: a cell with harnesses\' own efforts loads, stays whole when its effort is changed, and saves; an unknown name refuses the save', async t => {
  const boot = (build, held, change: (P: any) => unknown = () => {}) => {
    const home = tempDir(t, 'pact-cells-');
    mkdirSync(join(home, '.pact'));
    for (const [name, text] of Object.entries(held)) writeFileSync(join(home, '.pact', name), text as string);
    const { tiers, sensitive } = copyParts(DEFAULT_PARTS);
    tiers[0].build = build;
    change({ tiers, sensitive });
    const file = builderFile(t, { ...GOOD, tiers, sensitive });
    const checked = checkBuilder(REPO, file);
    assert.deepEqual(checked.refusals, []);
    return { P: bootPage({ page: buildPage(REPO, PAGE, file) }), home, findings: checked.findings.filter(f => /^(tiers|sensitive): /.test(f)) };
  };
  const save = async ({ P, home }) => {
    await send(P);
    return saveSetup(home, P.sent.at(-1)!.text).out;
  };
  const builder = ({ home }) => JSON.parse(readFileSync(join(home, '.pact', 'builder.json'), 'utf8'));
  const all = 'executor model, medium (claude: low, codex: medium, antigravity: high)';
  const known = boot(all, {}, p => (p.tiers.at(-1).build = all));
  assert.deepEqual(known.findings, []);
  openAgents(known.P);
  inAgents(known.P).app('Codex');
  assert.equal(inAgents(known.P).labelled('Codex, Quick: building effort').value, 'medium');
  inAgents(known.P).change('Codex, Quick: building effort', 'high');
  openSettings(known.P);
  known.P.button(known.P.ids.settings, 'Add a tier').click();
  await save(known);
  const saved = builder(known).tiers;
  assert.equal(saved.length, 4, 'the list is one tier longer');
  assert.equal(saved[0].build, 'executor model, high (claude: low, codex: high, antigravity: high)');
  assert.equal(saved.at(-1).build, all, 'a tier added takes the last one\'s efforts, brackets included');

  const mine = 'executor model, medium (mine: low)';
  const inRoute = p => (p.sensitive.build = mine);
  const unknown = boot(mine, {}, inRoute);
  assert.deepEqual(unknown.findings, ['tiers', 'sensitive'].map(part => `${part}: a cell gives mine its own effort, and the pact knows no harness with that id; fix the name, unless it is one of your own (harnesses.own)`));
  assert.match(await save(unknown), /^REFUSED: tiers: a cell gives mine its own effort, and no app has that id\. \[app\]\nNEXT: nothing was written\. Ask the owner to fix the name/m);
  assert.deepEqual(readdirSync(join(unknown.home, '.pact')), []);
  const described = boot(mine, { 'config.json': JSON.stringify({ schema: 1, harnesses: { own: [{ id: 'mine', name: 'Mine', detect: '~/.mine', rules: { path: '~/.mine/R.md' } }] } }) }, inRoute);
  await save(described);
  assert.equal(builder(described).tiers[0].build, mine);
});

// PACT-376 C4: once an app is removed, neither the open panel nor an undo step brings its id back into a cell.
test('PACT-376: a removed app stays out of the cells through an edit in the open panel, an undo and a redo', async t => {
  const tiers = copyParts(DEFAULT_PARTS).tiers;
  tiers[0].build = 'executor model, medium (claude: low, mine: high)';
  const P = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { ...GOOD, tiers })) });
  openAgents(P);
  const { labelled, change, app, open } = inAgents(P);
  const step = name => P.find(P.ids.wf, n => n.attrs['aria-label'] === name)[0].click();
  const cell = async () => /executor model, \w+ \(claude: \w+[^)]*\)/.exec((await exported(P)).split('**Quick**')[1])[0];
  open('Add an app of your own');
  for (const [field, value] of [['id', 'mine'], ['name', 'Mine'], ['detect folder', '~/.mine'], ['rules file', '~/.mine/R.md']]) typeInto(labelled(`New app: ${field}`), value);
  P.button(P.ids.agents, 'Add this app').click();
  app('Claude Code');
  change('Claude Code, Quick: building effort', 'xhigh');
  assert.equal(await cell(), 'executor model, medium (claude: xhigh, codex: medium, antigravity: medium, mine: high)');
  // PACT-387: an undo before the removal leaves a step to redo, straight after it.
  step('Undo');
  assert.equal(await cell(), 'executor model, medium (claude: low, mine: high)');
  app('Mine');
  P.button(P.ids.agents, 'Remove Mine').click();
  assert.equal(await cell(), 'executor model, medium (claude: low)');
  step('Redo');
  assert.equal(await cell(), 'executor model, medium (claude: xhigh, codex: medium, antigravity: medium)');
  step('Undo');
  assert.equal(await cell(), 'executor model, medium (claude: low)');
  app('Claude Code');
  change('Claude Code, Quick: building effort', 'high');
  assert.equal(await cell(), 'executor model, medium (claude: high, codex: medium, antigravity: medium)');
});

// #482 C9: the auto-compact window, a slider beside the usage limits, on at 400000 by default.
test('the auto-compact window starts on at 400000, saves nothing at the default, its value when set and 0 when Off, and refuses what the renderer refuses', () => {
  assert.deepEqual(L.PACT.compact, { name: 'auto-compact-window', min: 100000, max: 1000000, step: 10000, off: 0, def: 400000 });
  const s = L.initialState();
  assert.equal(s.compact, 400000);
  assert.equal(JSON.parse(L.buildFiles(s)[0].text).settings, undefined, 'the default is not written');
  s.compact = 600000;
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).settings, { 'auto-compact-window': 600000 });
  s.usage = 90;
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).settings, { 'usage-pause': 90, 'auto-compact-window': 600000 });
  s.usage = 75;
  s.compact = 0;
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).settings, { 'auto-compact-window': 0 });
  assert.deepEqual(L.problems(s), []);
  for (const bad of [99999, 410001, 1000001, 1100000, 0.5, NaN, null]) {
    s.compact = bad;
    assert.ok(L.problems(s).some(p => p.level === 'error' && p.where === 'auto-compact-window'), String(bad));
  }
  for (const ok of [0, 100000, 400000, 1000000]) {
    s.compact = ok;
    assert.deepEqual(L.problems(s), [], String(ok));
  }
});

// #482 C9: the control sits beside the usage limits, a range and a number with an On/Off chip.
test('the settings section draws the auto-compact window right after the weekly limit, as a range, a number and an Off chip', () => {
  // The page module's own text: the bundled page prints it in the bundler's formatting.
  const src = MODULE;
  const weekly = src.indexOf("limit('Weekly limit'");
  const compact = src.indexOf("limit('Auto-compact window'");
  assert.ok(weekly > 0 && compact > weekly);
  assert.ok(!src.slice(weekly + 10, compact).includes("limit('"), 'no other limit between them');
  assert.match(src.slice(compact, compact + 300), /state\.compact, cw\.min, cw\.max, cw\.def, v => \(state\.compact = v\), v => \(state\.compact = v\), 'tokens', cw\.step, cw\.off\)/);
});

// #262: a moves edit saves the whole part as one replace; an empty move stops a save.
test('an edited move saves the moves part as one replace, and an empty move stops a save', () => {
  const s = L.startState();
  s.parts.moves[2].text = 'One line, then two.';
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).edits, [{ mark: 'moves', op: 'replace', file: 'moves.md' }]);
  assert.deepEqual(L.problems(s), []);
  s.parts.moves[2].text = '';
  assert.ok(L.problems(s).some(p => p.level === 'error' && p.where === 'moves'), JSON.stringify(L.problems(s)));
  s.usage = 101;
  assert.ok(L.problems(s).some(p => p.level === 'error' && p.where === 'usage-pause'));
});

// #262 addendum 3: a prompt edited on the page saves the agent's whole file, its model and effort lines from the pickers, and no setting.
test('an edited prompt saves the agent\'s whole file into agents/, its model and effort from the pickers, and no agents setting for it', () => {
  const s = L.initialState();
  const scout = L.PACT.agents.find(a => a.name === 'scout');
  s.own.scout = scout.file.replace(/\n---\n\n[\s\S]*$/, '\n---\n\nFind things, briefly.\n');
  s.agents.scout.model = 'haiku';
  assert.deepEqual(L.ownProblems(s), []);
  const files = L.buildFiles(s);
  assert.equal(JSON.parse(files[0].text).agents, undefined, 'an own file sets its own model; the renderer refuses both');
  const f = files.find(x => x.path === 'agents/scout.md');
  assert.match(f.text, /^model: haiku$/m);
  assert.match(f.text, /\n---\n\nFind things, briefly\.\n$/);
  // Back to default: no file, no setting beyond the picker's.
  L.resetPrompt(s, 'scout');
  assert.equal(L.buildFiles(s).some(x => x.path.startsWith('agents/')), false);
});

// #262: the Tools field reads and writes the file's tools line; empty drops it, so the agent gets every tool.
test('the Tools field sets an agent file\'s tools line, adds one after the description, and drops it when empty', () => {
  const scout = L.PACT.agents.find(a => a.name === 'scout').file;
  assert.equal(L.fileTools(scout), '[Read, Glob, Grep]');
  assert.match(L.withTools(scout, 'Read, Grep'), /^tools: Read, Grep$/m);
  assert.equal(L.fileTools(L.withTools(scout, '')), '');
  const bare = '---\nname: x\ndescription: D.\n---\n\nBody.\n';
  assert.equal(L.withTools(bare, 'Read'), '---\nname: x\ndescription: D.\ntools: Read\n---\n\nBody.\n');
});

// #262 addendum 3: Add agent starts from a template the gate takes; a bad or taken name is refused.
test('Add agent starts a new agent from the template, and refuses a taken or malformed name; a broken file is the page\'s error', () => {
  const s = L.initialState();
  assert.match(L.addAgent(s, 'scout'), /already/);
  assert.match(L.addAgent(s, 'My Agent'), /lowercase/);
  assert.equal(L.addAgent(s, 'my-reviewer'), null);
  assert.match(s.own['my-reviewer'], /^---\nname: my-reviewer\n/);
  assert.match(s.own['my-reviewer'], /^tools: Read, Glob, Grep$/m);
  // PACT-135: a new agent starts on the planning role at medium effort.
  assert.match(s.own['my-reviewer'], /^model: planning\neffort: medium$/m);
  assert.deepEqual({ ...s.agents['my-reviewer'] }, { model: 'planning', effort: 'medium' });
  assert.deepEqual(L.ownProblems(s), []);
  assert.ok(L.buildFiles(s).some(x => x.path === 'agents/my-reviewer.md'));
  s.own['my-reviewer'] = s.own['my-reviewer'].replace('name: my-reviewer', 'name: other');
  assert.ok(L.problems(s).some(p => p.level === 'error' && p.where === 'my-reviewer'), JSON.stringify(L.problems(s)));
  // Removing a new agent drops its file and its picker.
  L.resetPrompt(s, 'my-reviewer');
  assert.equal(s.agents['my-reviewer'], undefined);
  assert.equal(atDefaults(s), true);
});

// #262 C13: scout is set like any lens.
test('every pact agent takes a model and effort, scout included, and only a change from the file is written', () => {
  assert.deepEqual(L.PACT.agents.map(a => a.name), ['adversarial-lens', 'behaviour-lens', 'conventions-lens', 'data-lens', 'executability-lens', 'integrity-lens', 'reader-lens', 'scout', 'unstated-lens']);
  assert.ok(L.PACT.agents.every(a => a.configurable));
  const s = L.startState();
  assert.deepEqual(Object.keys(s.agents).sort(), L.PACT.agents.map(a => a.name));
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text), AT_DEFAULT);
  s.agents['integrity-lens'].effort = 'high';
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).agents, { 'integrity-lens': { effort: 'high' } });
  s.agents['integrity-lens'].model = 'sonnet';
  s.agents['data-lens'].model = 'sonnet';
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).agents, { 'data-lens': { model: 'sonnet' }, 'integrity-lens': { model: 'sonnet', effort: 'high' } });
  assert.deepEqual(L.PACT.agentChoices, { efforts: ['low', 'medium', 'high', 'xhigh', 'max'] });
  s.agents.scout.effort = 'medium';
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).agents.scout, { effort: 'medium' });
});

// #262 C16
test('a models list is kept, and a model ID reaches config.json and the tier text exactly as typed', () => {
  const s = L.initialState();
  // The list starts as the three roles; a role cell reads as a role, and an agent file takes its one word.
  assert.deepEqual(s.models, ['planning model', 'executor model', 'light model']);
  assert.deepEqual([...s.models, 'Opus', 'my-model'].map(agentModelOf), ['planning', 'executor', 'light', 'opus', 'my-model']);
  assert.ok(modelChoiceOk('planning model, low'));
  assert.ok(!modelChoiceOk('review model, low'), 'only the three roles hold a space');
  s.models.push('claude-opus-5-5');
  s.agents['integrity-lens'].model = 'claude-opus-5-5';
  s.agents['integrity-lens'].effort = 'xhigh';
  s.agents.scout.model = 'fable';
  s.parts.tiers[2].build = 'claude-opus-5-5, xhigh';
  assert.deepEqual(L.problems(s).filter(p => p.level === 'error'), []);
  const config = JSON.parse(L.buildFiles(s)[0].text);
  assert.deepEqual(config.agents['integrity-lens'], { model: 'claude-opus-5-5', effort: 'xhigh' });
  assert.deepEqual(config.agents.scout, { model: 'fable' });
  assert.match(L.buildFiles(s).find(f => f.path === 'blocks/tiers.md').text, /claude-opus-5-5, xhigh/);
  // A model the gate would refuse is the page's error too.
  s.models.push('claude opus');
  assert.ok(L.problems(s).some(p => p.where === 'models' && p.level === 'error'));
});

test('the page takes each lens\'s class from the renderer: five security-set, two of them egress, integrity-lens plain', () => {
  const cls = Object.fromEntries(L.PACT.agents.filter(a => a.configurable).map(a => [a.name, `${a.security ? 'security-set' : 'plain'} ${a.egress ? 'egress' : 'local'}`]));
  assert.deepEqual(cls, {
    'adversarial-lens': 'security-set egress',
    'behaviour-lens': 'security-set egress',
    'conventions-lens': 'plain local',
    'data-lens': 'security-set local',
    'executability-lens': 'security-set local',
    'integrity-lens': 'plain local',
    'reader-lens': 'plain local',
    scout: 'plain local',
    'unstated-lens': 'security-set local',
  });
});

// #261 C12
test('the page shows each pact agent with its model and effort, as its file sets them, and where the pact names it', () => {
  const names = readdirSync(join(REPO, 'pact', 'agents')).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)).sort();
  assert.deepEqual(L.PACT.agents.map(a => a.name), names);
  for (const a of L.PACT.agents) {
    const file = join(REPO, 'pact', 'agents', `${a.name}.md`);
    const head = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(file, 'utf8'))[1];
    assert.match(head, new RegExp(`^model: ${a.model}$`, 'm'));
    assert.match(head, new RegExp(`^effort: ${a.effort}$`, 'm'));
  }
  // #262 S8: the moves name no lens; each lens is named by its offers in the workflow and its row in the roster, and scout by neither.
  for (const a of L.PACT.agents) assert.deepEqual(a.runs.map(r => r.mark), a.name === 'scout' ? [] : ['workflow', 'lenses'], a.name);
});
// ------------------------------------------------------------ the page's checks against the renderer's

/** Run the renderer's own check on the real pact, with `home`'s configuration, in this process. */
function render(t, home) {
  return runCore('render', [join(REPO, 'pact', 'rules.md'), tempDir(t, 'pact-builder-out-'), home, join(REPO, 'builder', 'default-config')]);
}

/** Render the real pact with a user file whose one edit adds `block` after the moves; true when the renderer refuses. */
function rendererRefuses(t, block) {
  const h = tempDir(t, 'pact-builder-home-');
  mkdirSync(join(h, '.pact', 'blocks'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), '{ "schema": 1, "edits": [ { "mark": "moves", "op": "add-after", "file": "b.md" } ] }\n');
  writeFileSync(join(h, '.pact', 'blocks', 'b.md'), block);
  return render(t, h).failed;
}

/** Render the real pact with the page's files for `state` in a throwaway home, each where the page says it goes; the renderer's report. */
function renderSaved(t, state) {
  const h = tempDir(t, 'pact-builder-home-');
  writePageFiles(h, L.buildFiles(state));
  return render(t, h);
}

// #262: the page's saved files for an edited move and an added one render through the renderer.
test('an edited and an added move render through the renderer', t => {
  const s = L.initialState();
  s.parts.moves[0].text = 'I sense the work my own way.';
  s.parts.moves.push({ lead: 'Leave it better', text: 'I leave the code a little better than I found it.' });
  assert.deepEqual(L.problems(s), []);
  const r = renderSaved(t, s);
  assert.equal(r.failed, false, r.stdout);
});

const BLOCKS = [
  ['a plain line', 'Read me the done-criteria back.\n', false],
  ['a tab inside a line', 'Read\tme the criteria.\n', false],
  ['a blank line', 'One.\n\nTwo.\n', false],
  ['a leading space', ' Indented.\n', false],
  ['a leading tab', '\tIndented.\n', false],
  ['a code fence', '```\n', false],
  ['an ATX heading', '# Heading\n', false],
  ['a setext underline', 'Title\n=====\n', false],
  ['a thematic break', '***\n', false],
  ['a numbered line', '1. First\n', false],
  ['an import', 'See @notes.md for more.\n', false],
  ['a comment opener', `Hidden ${'<'}!-- x --> text.\n`, false],
  ['a zero-width space', `Zero${String.fromCodePoint(0x200b)}width.\n`, true],
  ['a control character', `Bell${String.fromCodePoint(7)}.\n`, true],
  ['CRLF line endings', 'One.\r\nTwo.\r\n', false],
  ['a lone carriage return', 'One.\rTwo.\n', true],
  ['an empty block', '\n', true],
  ['two trailing line feeds', 'One.\n\n', true],
  ['a block over 16 KiB', `${'a'.repeat(16 * 1024)}\n`, true],
  ['a block over 16 KiB only by its CRLF line endings', 'aaa\r\n'.repeat(4 * 1024 - 1), true],
];

for (const [name, block, refusedByPage] of BLOCKS) {
  test(`the page's block check agrees with the renderer: ${name}`, t => {
    assert.equal(L.blockProblems(block).length > 0, refusedByPage, JSON.stringify(L.blockProblems(block)));
    assert.equal(rendererRefuses(t, block), refusedByPage);
  });
}

// #262 addendum 4: a shipped preset carries only what its file gives; a refused one stops the build.
test('a shipped preset is carried with only the parts, models and agent files it gives; a refused preset stops the build', t => {
  const dir = tempDir(t, 'pact-presets-');
  writeFileSync(join(dir, 'level-1.json'), JSON.stringify({ schema: 1, title: 'Level 1', tiers: [{ id: 'only', name: 'Only', fits: 'All work', plan: 'none', build: 'Sonnet, medium' }], agentFiles: { mine: '---\nname: mine\n---\n' } }));
  const [p] = shippedPresets(REPO, pactData(REPO), dir);
  assert.deepEqual([p.id, p.title, Object.keys(p.parts), Object.keys(p.agentFiles)], ['level-1', 'Level 1', ['tiers'], ['mine']]);
  writeFileSync(join(dir, 'z-bad.json'), JSON.stringify({ schema: 1, tiers: [] }));
  assert.throws(() => shippedPresets(REPO, pactData(REPO), dir), /the preset z-bad\.json is refused: .*1 to 6 tiers/);
});

// #203 S6, C5, PACT-96 S5: the builder runs as the installed kit, from the rules source, and writes its page by default to the fixed path in the pact folder; --out goes only somewhere new, outside any repo, Claude folder or pact folder.
test('the builder kit builds a page from a builder file, refuses to rebuild itself, and refuses an output in the kit, the pact folder, the Claude home, a .claude folder, a git work tree or over a file', t => {
  const home = join(tempDir(t, 'pact-kit-'), 'user-home');
  const claudeHome = join(tempDir(t, 'pact-kit-claude-'), 'claude-home');
  mkdirSync(claudeHome);
  const kit = join(home, '.pact', 'builder');
  // The gate's own kit list, the agents and presets by their folders, so the test runs the kit that installs.
  for (const rel of [...BUILDER_KIT.filter(r => r !== KIT_RULES_REL), 'pact/agents', 'pact/commands', 'pact/workflows', 'pact/review.md', 'pact/posting.md', 'pact/settings.overlay.json', 'builder/presets', 'builder/default-config']) copyInstalled(rel, join(kit, rel));
  installDeps(home);
  cpSync(join(REPO, 'pact', 'rules.md'), join(kit, 'pact', 'rules.source.md'));
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  Object.assign(env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: claudeHome });
  const cli = args => spawnSync(process.execPath, [join(kit, 'builder', 'build.mjs'), ...args], { encoding: 'utf8', env, cwd: dirname(home) });
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  const ok = cli(['--builder', f]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const wrote = /^WROTE (.+)$/m.exec(ok.stdout)[1];
  assert.equal(wrote, join(home, '.pact', 'scriptorium.html'), 'the page is written, by default, at the fixed path in the pact folder');
  assert.deepEqual(pageProblems(readFileSync(wrote, 'utf8')), []);
  const existing = join(tempDir(t, 'pact-kit-there-'), 'there.html');
  writeFileSync(existing, 'mine');
  const self = cli([]);
  assert.equal(self.status, 1);
  assert.match(self.stdout, /never rebuilds its own page/);
  assert.match(cli(['--nope']).stdout, /^usage: node builder\/build\.mjs /);
  const repo = tempDir(t, 'pact-kit-repo-');
  mkdirSync(join(repo, '.git'));
  mkdirSync(join(repo, 'deep'));
  const dotClaude = join(tempDir(t, 'pact-kit-dot-'), '.claude');
  mkdirSync(dotClaude);
  const dotPact = join(tempDir(t, 'pact-kit-dot-'), '.pact');
  mkdirSync(dotPact);
  // The child's environment names the Claude home, so that refusal is a real run; the others go by the path alone.
  const inClaude = cli(['--builder', f, '--out', join(claudeHome, 'mine.html')]);
  assert.equal(inClaude.status, 1, inClaude.stdout);
  assert.match(inClaude.stdout, /outside the Claude home folder/);
  for (const [out, why] of [
    [join(kit, 'mine.html'), /outside the builder kit/],
    [join(home, '.pact', 'mine.html'), /any \.claude or \.pact folder/],
    [join(dotClaude, 'mine.html'), /any \.claude or \.pact folder/],
    [join(dotPact, 'mine.html'), /any \.claude or \.pact folder/],
    [join(repo, 'deep', 'mine.html'), /outside any git work tree/],
    [wrote, /outside the Claude home folder/],
    [existing, /must be a new file/],
  ] satisfies [string, RegExp][]) {
    assert.match(String(outProblem(kit, out, f)), why, out);
  }
  cpSync(join(REPO, 'pact', 'rules.md'), join(kit, 'pact', 'rules.md'));
  const both = cli(['--builder', f, '--check']);
  assert.notEqual(both.status, 0);
  assert.match(both.stdout + both.stderr, /both pact\/rules\.md and pact\/rules\.source\.md/);
});

// PACT-96 S5, C5: with no --out the page goes to the fixed page path in the pact folder and replaces the last one; only that path is let into it, and only as a plain file.
test('with no --out the page lands at .pact/scriptorium.html in the home folder, a second run replaces it, and a link there or an --out into the pact or Claude folder is refused', t => {
  const home = join(tempDir(t, 'pact-home-'), 'user');
  const claudeHome = join(tempDir(t, 'pact-home-claude-'), 'claude');
  mkdirSync(home);
  mkdirSync(claudeHome);
  // CLAUDE_CONFIG_DIR is set, and moves nothing of the page's.
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: claudeHome };
  delete env.NODE_OPTIONS;
  const cli = args => spawnSync(process.execPath, [join(REPO, 'builder', 'build.mts'), ...args], { encoding: 'utf8', env });
  const page = join(home, '.pact', 'scriptorium.html');
  const first = cli(['--builder', builderFile(t, { ...GOOD, title: 'First title' }, GOOD_BLOCKS)]);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.equal(/^WROTE (.+)$/m.exec(first.stdout)[1], page);
  assert.match(readFileSync(page, 'utf8'), /First title/);
  assert.match(first.stdout, /^NOTE the page sits in your pact folder, beside your builder file, .*you may delete the file when you are done with it$/m);
  assert.doesNotMatch(first.stdout, /delete its folder/);
  // A second run replaces the page, through a temporary file that is gone after.
  const second = cli(['--builder', builderFile(t, { ...GOOD, title: 'Second title' }, GOOD_BLOCKS)]);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.doesNotMatch(readFileSync(page, 'utf8'), /First title/);
  assert.match(readFileSync(page, 'utf8'), /Second title/);
  assert.deepEqual(readdirSync(join(home, '.pact')), ['scriptorium.html']);
  // Only the default path is let through: --out into the pact or Claude folder is refused, the fixed path itself included.
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  for (const out of [page, join(home, '.pact', 'other.html'), join(claudeHome, 'other.html')]) {
    const r = cli(['--builder', f, '--out', out]);
    assert.equal(r.status, 1, `${out}: ${r.stdout}`);
    assert.match(r.stdout, /outside the Claude home folder/);
  }
  // A link at the path is refused, and what it points at is left as it was.
  const away = tempDir(t, 'pact-away-');
  rmSync(page);
  symlinkSync(away, page, WIN ? 'junction' : 'dir');
  const linked = cli(['--builder', f]);
  assert.equal(linked.status, 1, linked.stdout);
  assert.match(linked.stdout, /REFUSE .*not a plain file/);
  assert.deepEqual(readdirSync(away), []);
  assert.deepEqual(readdirSync(join(home, '.pact')), ['scriptorium.html']);
  assert.deepEqual(readdirSync(claudeHome), []);
  // A link to a plain file is refused too, where the platform lets the test make one; the file it points at is left as it was.
  rmSync(page, { recursive: true, force: true });
  const target = join(away, 'target.html');
  writeFileSync(target, 'mine');
  let fileLink = true;
  try {
    symlinkSync(target, page, 'file');
  } catch (e) {
    if (!['EPERM', 'EACCES', 'ENOSYS'].includes(e.code)) throw e;
    fileLink = false;
  }
  if (fileLink) {
    const toFile = cli(['--builder', f]);
    assert.equal(toFile.status, 1, toFile.stdout);
    assert.match(toFile.stdout, /REFUSE .*not a plain file/);
    assert.equal(readFileSync(target, 'utf8'), 'mine');
  }
});

// The protected set, item 2: a shipped preset never drops the security pair on the sensitive route, or its one offer when the route wasn't taken.
// A preset's workflow names its own tiers, so it carries them: taken after another preset, it never keeps that one's tiers.
// PACT-463, PACT-472: its Cost limits are the rules file's, so no preset drifts from them unseen.
test('every shipped preset carries its tiers, the pact\'s Cost limits, and a workflow that offers the security pair on the sensitive route and once more when it was not taken', () => {
  const presets = shippedPresets(REPO, pactData(REPO));
  assert.ok(presets.length >= 6, 'the six presets ship');
  for (const p of presets) {
    assert.ok(p.parts.tiers && p.parts.workflowGraph, p.id);
    assert.deepEqual(p.parts.costLimits, DEFAULT_PARTS.costLimits, p.id);
    const whens = p.parts.workflowGraph.offers.filter(o => o.on && ['adversarial-lens', 'data-lens'].every(a => o.agents.includes(a))).map(o => o.when);
    assert.ok(whens.includes('sensitive') && whens.includes('sensitive-declined'), p.id);
  }
});

// #262 addendum 4: a shared file is checked as the page can, and refused with why.
test('a shared file opens as a preset only when the page can use it, and says why when not', () => {
  assert.match(L.presetFromText('{').refuse, /not valid JSON/);
  assert.match(L.presetFromText('{"schema": 1, "presets": []}').refuse, /keys a builder file doesn't: presets/);
  assert.match(L.presetFromText('{"schema": 1, "tiers": []}').refuse, /tiers: tiers must list 1 to 6 tiers/);
  assert.match(L.presetFromText('{"schema": 1, "agentFiles": {"Bad": "x"}}').refuse, /^agentFiles entry 1 is not an agent name with a file$/);
  assert.match(L.presetFromText('{"schema": 1}').refuse, /gives no part, models, agent files or skill sources/);
  // Tiers without a workflow meet the pact's workflow: its offers take the tiers that exist.
  const r = L.presetFromText(JSON.stringify({ schema: 1, title: 'Two tiers', tiers: [{ id: 'light', name: 'Light', fits: 'Small', plan: 'none', build: 'Sonnet, medium' }, { id: 'full', name: 'Full', fits: 'The rest', plan: 'Opus, high', build: 'Sonnet, medium' }] }));
  assert.equal(r.refuse, undefined);
  assert.deepEqual(L.presetPicks(r.preset), ['part:tiers']);
});

// #302 C6: a saved builder file that still names the retired lens loads without the name, with a note, on both load paths; its agent file is not taken.
const staleDoc = () => {
  const g = copyParts(DEFAULT_PARTS).workflowGraph;
  g.offers = [
    { id: 'design-spec-pair', stage: 'design', when: 'tiers', tiers: ['standard', 'thorough'], words: '', agents: ['executability-lens', 'good-enough-lens'], on: true },
    { id: 'design-unstated', stage: 'design', when: 'tiers', tiers: ['standard', 'thorough'], words: '', agents: ['unstated-lens'], on: true },
    { id: 'only-old', stage: 'design', when: 'tiers', tiers: ['standard'], words: '', agents: ['good-enough-lens'], on: true },
    ...g.offers.filter(o => o.stage === 'test'),
    { id: 'test-unstated', stage: 'test', when: 'tiers', tiers: ['standard', 'thorough'], words: '', agents: ['unstated-lens'], on: true },
  ];
  return {
    schema: 1,
    workflowGraph: g,
    lenses: [{ agents: ['executability-lens', 'good-enough-lens'], label: 'the spec pair', asks: 'Would it run?' }, { agents: ['good-enough-lens'], label: 'old', asks: 'x' }, { agents: ['unstated-lens'], label: 'the gatekeeper', asks: 'y' }],
    qualities: [{ quality: 'Safety', measure: 'x', lenses: ['good-enough-lens', 'behaviour-lens'] }],
    agentFiles: { 'good-enough-lens': '---\nname: good-enough-lens\n---\nmine\n' },
  };
};

test('bad case: a shared file naming good-enough-lens loads with the name taken out and a note; a clean file carries none', () => {
  const r = L.presetFromText(JSON.stringify(staleDoc()));
  assert.equal(r.refuse, undefined, r.refuse);
  assert.equal(r.preset.droppedRetired, true);
  assert.ok(!JSON.stringify(r.preset).includes('good-enough-lens'), 'the retired name survived the load');
  const offers = r.preset.parts.workflowGraph.offers;
  assert.deepEqual(offers.filter(o => o.stage === 'design').map(o => [o.id, o.agents]), [['design-spec-pair', ['executability-lens', 'unstated-lens']]], 'the spec pair takes the second lens, and the emptied and the separate offers go');
  assert.deepEqual(offers.filter(o => o.stage === 'test').map(o => [o.id, o.agents]), [...DEFAULT_PARTS.workflowGraph.offers.filter(o => o.stage === 'test').map(o => [o.id, o.agents]), ['test-unstated', ['unstated-lens']]], 'the Test offers stay as given, an old lone one included');
  assert.deepEqual(r.preset.parts.lenses.map(x => x.agents), [['executability-lens', 'unstated-lens'], ['unstated-lens']], 'an emptied row goes');
  assert.deepEqual(r.preset.parts.qualities[0].lenses, ['behaviour-lens']);
  assert.equal(r.preset.agentFiles, undefined);
  assert.ok(PAGE.includes('named an agent the pact retired'), 'the take dialog carries the note');
  const clean = L.presetFromText(JSON.stringify({ schema: 1, qualities: [{ quality: 'Safety', measure: 'x', lenses: ['executability-lens'] }] }));
  assert.equal(clean.refuse, undefined, clean.refuse);
  assert.equal(clean.preset.droppedRetired, undefined);
});

test('bad case: a builder file naming good-enough-lens, built into a page, starts without the name and with the note flag', t => {
  const file = builderFile(t, staleDoc());
  const checked = checkBuilder(REPO, file);
  assert.deepEqual(checked.refusals, []);
  assert.ok(checked.findings.some(x => /names an agent the pact retired/.test(x)), checked.findings.join(' / '));
  const page = buildPage(REPO, PAGE, file);
  const got = vm.runInContext(`${pageScript(page)}
;JSON.stringify({ s: initialState(), files: buildFiles(initialState()), flag: PACT.droppedRetired })`, vm.createContext({}));
  const { s, files, flag } = JSON.parse(got);
  assert.equal(flag, true);
  assert.ok(!JSON.stringify(s).includes('good-enough-lens'), 'the saved state kept the retired name');
  assert.ok(!files.some(x => /good-enough-lens/.test(x.path || x.name || '')), 'a save writes the retired agent file');
});

// #302 C6, #377 C4: the half-of-a-pair warning fires for a lone lens at any stage; unstated-lens alone at Test is no exception.
test('an offer of one lens of a pair draws the warning, unstated-lens alone at Test included', () => {
  const warns = p => partsProblems(p).filter(x => x.level === 'warn' && /half of/.test(x.text)).map(x => x.text);
  assert.deepEqual(warns(copyParts(DEFAULT_PARTS)), []);
  const lone = copyParts(DEFAULT_PARTS);
  lone.workflowGraph.offers.find(o => o.id === 'test-qa-pair').agents = ['behaviour-lens'];
  assert.match(warns(lone).join(), /offer test-qa-pair: half of/);
  const design = copyParts(DEFAULT_PARTS);
  design.workflowGraph.offers.find(o => o.id === 'design-spec-pair').agents = ['unstated-lens'];
  assert.match(warns(design).join(), /offer design-spec-pair: half of/);
  // A saved file that still carries the old one-lens row and its Test offer draws the warning too.
  const old = copyParts(DEFAULT_PARTS);
  old.lenses.push({ agents: ['unstated-lens'], label: 'the gatekeeper', asks: 'What need did nobody write down?' });
  old.workflowGraph.offers.push({ id: 'test-unstated', stage: 'test', when: 'tiers', tiers: ['standard', 'thorough'], words: '', agents: ['unstated-lens'], on: true });
  assert.match(warns(old).join(), /offer test-unstated: half of executability-lens and unstated-lens/);
  // A one-lens row added to a file never switches the warning off.
  const added = copyParts(DEFAULT_PARTS);
  added.lenses.push({ agents: ['adversarial-lens'], label: 'mine', asks: 'x' });
  added.workflowGraph.offers.push({ id: 'test-lone-adv', stage: 'test', when: 'every-build', words: '', agents: ['adversarial-lens'], on: true });
  assert.match(warns(added).join(), /offer test-lone-adv: half of/);
});

// #377 C1: every lens of the pact is offered in a pair, in the default, every preset and every example block.
test('no default lens row, and no offer in the default, a preset or an example block, names one pact lens alone', () => {
  const pact = new Set(DEFAULT_PARTS.lenses.flatMap(r => r.agents));
  assert.deepEqual(DEFAULT_PARTS.lenses.filter(r => r.agents.length < 2).map(r => r.label), []);
  const lone = (where, offers) => offers.filter(o => o.agents.length < 2).map(o => `${where}: ${o.id}`);
  const found = [...lone('default', DEFAULT_PARTS.workflowGraph.offers), ...shippedPresets(REPO, pactData(REPO)).flatMap(p => lone(p.id, p.parts.workflowGraph?.offers ?? []))];
  const blocks = join(REPO, 'examples', 'pact-config', 'blocks');
  for (const name of readdirSync(blocks).filter(n => n.endsWith('.md'))) {
    const text = readFileSync(join(blocks, name), 'utf8');
    // A lenses row's first cell, or one offer in a workflow cell: the pact lenses it names.
    const named = s => [...s.matchAll(/`([a-z-]+)`/g)].map(m => m[1]).filter(a => pact.has(a));
    const rows = text.split('\n').filter(l => l.startsWith('| `'));
    const firsts = name.startsWith('lenses-') ? rows.map(l => l.split('|')[1]) : [];
    const offers = name.startsWith('workflow-') ? text.split('\n').filter(l => l.startsWith('| ')).flatMap(l => l.split('|').flatMap(c => c.split('; ').filter(s => /^`[a-z-]+-lens`.*: /.test(s.trim())).map(s => s.split(':')[0]))) : [];
    for (const s of [...firsts, ...offers]) if (named(s).length === 1) found.push(`${name}: ${s.trim()}`);
  }
  assert.deepEqual(found, []);
});

test('a separate gatekeeper offer that reaches wider than the spec pair stays when a saved file is loaded', () => {
  const doc = staleDoc();
  doc.workflowGraph.offers.find(o => o.id === 'design-unstated').tiers = ['quick', 'standard', 'thorough'];
  const r = L.presetFromText(JSON.stringify(doc));
  assert.equal(r.refuse, undefined, r.refuse);
  assert.ok(r.preset.parts.workflowGraph.offers.some(o => o.id === 'design-unstated'), 'the wider offer was removed');
});

// #262 addendum 4: only what is ticked is taken; the rest stays the person's, and the parts agree with the tiers taken.
test('taking a preset replaces only the ticked parts and agent files, and the workflow follows the tiers taken', () => {
  const { preset } = L.presetFromText(JSON.stringify({ schema: 1, tiers: [{ id: 'light', name: 'Light', fits: 'Small', plan: 'none', build: 'Sonnet, medium' }, { id: 'full', name: 'Full', fits: 'The rest', plan: 'Opus, high', build: 'Sonnet, medium' }], moves: [{ lead: 'Theirs', text: 'Their move.' }], agentFiles: { scout: '---\nname: scout\nmodel: opus\neffort: low\n---\n', mine: '---\nname: mine\n---\n' } }));
  const s = L.initialState();
  const out = L.takePreset(s, preset, ['part:tiers', 'agent:scout']);
  assert.deepEqual(out, ['scout']);
  const got = JSON.parse(JSON.stringify(s));
  assert.deepEqual([got.parts.tiers.map(t => t.id), got.parts.moves[0].lead, Object.keys(got.own), got.agents.scout.model], [['light', 'full'], L.initialState().parts.moves[0].lead, ['scout'], 'opus']);
  assert.equal(got.parts.sensitive.tier, 'full');
  assert.deepEqual(got.parts.workflowGraph.stages.find(x => x.id === 'design').skipAt, []);
});

// ------------------------------------------------------------ #283: a person's own presets

/** The pact's packages where the install puts them, <home>/.pact/deps, beside the kit (PACT-294). */
function installDeps(home) {
  const deps = join(home, '.pact', 'deps');
  mkdirSync(deps, { recursive: true });
  for (const f of ['package.json', 'package-lock.json']) cpSync(join(REPO, 'pact', 'deps', f), join(deps, f));
  cpSync(join(REPO, 'pact', 'deps', 'node_modules'), join(deps, 'node_modules'), { recursive: true });
}

/** The installed kit laid out in a fresh home folder; `cli` runs its build.mjs with that folder as the home. */
function kitHome(t) {
  const home = join(tempDir(t, 'pact-own-'), 'user-home');
  const kit = join(home, '.pact', 'builder');
  for (const rel of [...BUILDER_KIT.filter(r => r !== KIT_RULES_REL), 'pact/agents', 'pact/commands', 'pact/workflows', 'pact/review.md', 'pact/posting.md', 'pact/settings.overlay.json', 'builder/presets', 'builder/default-config']) copyInstalled(rel, join(kit, rel));
  installDeps(home);
  cpSync(join(REPO, 'pact', 'rules.md'), join(kit, 'pact', 'rules.source.md'));
  // PACT-114: the kit's page goes to <home>/.pact by default, so every home the child could read is this temp one.
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: join(home, '.claude'), HOME: home, USERPROFILE: home };
  delete env.NODE_OPTIONS;
  const cli = args => spawnSync(process.execPath, [join(kit, 'builder', 'build.mjs'), ...args], { encoding: 'utf8', env, cwd: dirname(home) });
  return { home, kit, presets: join(home, '.pact', 'presets'), cli };
}

// PACT-294: the kit's strict JSON reader loads jsonc-parser from ~/.pact/deps; with none there it refuses, naming the step that installs them.
test('bad case: the builder kit with no packages in ~/.pact/deps refuses with the NEXT line that installs them', t => {
  const { home, cli } = kitHome(t);
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  assert.equal(cli(['--builder', f, '--check']).status, 0, 'control: the kit with its packages checks the file');
  rmSync(join(home, '.pact', 'deps'), { recursive: true, force: true });
  const r = cli(['--builder', f, '--check']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const out = r.stdout.trim().split(/\r?\n/);
  assert.match(out.at(-2) ?? '', /^REFUSE the pact's npm packages are not installed/, r.stdout);
  assert.equal(out.at(-1), NEXT_FOR.deps);
  assert.equal(r.stderr, '');
  // The renderer's check as the kit's builder loads it, run alone, names the rule `deps`, never `internal`, and the same NEXT line.
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.NODE_OPTIONS;
  const kit = join(home, '.pact', 'builder');
  // A config file, so the reader needs jsonc-parser; the output folder exists and is empty.
  writeFileSync(join(home, '.pact', 'config.json'), readFileSync(join(REPO, 'examples', 'pact-config', 'config.json')));
  const outDir = tempDir(t, 'pact-own-out-');
  const rr = spawnSync(process.execPath, ['--input-type=module', '-e', 'const { check } = await import(process.argv[1]); console.log(check(process.argv.slice(2)).lines.join("\\n"));', pathToFileURL(join(kit, 'gates', 'render-core.mjs')).href, join(kit, KIT_RULES_REL), outDir, home], { encoding: 'utf8', env });
  const rout = rr.stdout.trim().split(/\r?\n/);
  assert.match(rout.at(-3) ?? '', /^FAIL deps: the pact's npm packages are not installed/, rr.stdout + rr.stderr);
  assert.deepEqual(rout.slice(-2), [NEXT_FOR.deps, 'RESULT: fail']);
});

const ONE_TIER = [{ id: 'only', name: 'Only', fits: 'All work', plan: 'none', build: 'Sonnet, medium' }];
const findingLines = out => out.split('\n').filter(l => l.startsWith('FINDING presets')).map(l => l.replace(/\r$/, ''));

/** Run the kit's page on `f` and read the page it wrote. */
function ownPage(t, k, f) {
  const r = k.cli(['--builder', f]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const wrote = /^WROTE (.+)$/m.exec(r.stdout)[1];
  // PACT-114: the page must land in this test's temp home, and only that file is removed.
  const rel = relative(realpathSync.native(k.home), realpathSync.native(wrote));
  assert.ok(rel !== '' && !rel.startsWith('..') && !isAbsolute(rel), `the page was written outside the test's temp home: ${wrote}`);
  t.after(() => rmSync(wrote, { force: true }));
  return { r, text: readFileSync(wrote, 'utf8') };
}

// #283 C1
test('C1: the kit lists a person\'s good preset under ownPresets, with only what it gives, and prints no finding', t => {
  const k = kitHome(t);
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  const none = ownPage(t, k, f);
  assert.deepEqual(pageLogic(none.text).PACT.ownPresets, []);
  assert.deepEqual(findingLines(none.r.stdout), [], 'no presets folder is no finding');
  assert.ok(!/^LISTED/m.test(none.r.stdout));
  mkdirSync(k.presets, { recursive: true });
  writeFileSync(join(k.presets, 'mine.json'), JSON.stringify({ schema: 1, title: 'Mine', tiers: ONE_TIER, models: ['Opus'], agentFiles: { mine: '---\nname: mine\n---\n' } }));
  const { r, text } = ownPage(t, k, f);
  assert.deepEqual(findingLines(r.stdout), []);
  assert.deepEqual(r.stdout.split('\n').filter(l => l.startsWith('LISTED')).map(l => l.trim()), ['LISTED presets/mine.json']);
  const P = pageLogic(text).PACT;
  assert.equal(P.ownPresets.length, 1);
  const [p] = P.ownPresets;
  assert.deepEqual([p.id, p.title, Object.keys(p.parts), p.models, Object.keys(p.agentFiles)], ['mine', 'Mine', ['tiers'], ['Opus'], ['mine']]);
  assert.deepEqual(P.presets, pageLogic(none.text).PACT.presets, 'presets holds the shipped ones only');
  assert.deepEqual(P.presets, shippedPresets(REPO, pactData(REPO)));
});

// #283 C2
test('C2: a bad personal preset is left out with a finding on every run, no message quotes a file, and 16 are read at most', t => {
  const k = kitHome(t);
  mkdirSync(k.presets, { recursive: true });
  const put = (name, doc) => writeFileSync(join(k.presets, name), typeof doc === 'string' ? doc : JSON.stringify(doc));
  put('a-bad-tiers.json', { schema: 1, tiers: [] });
  put('a b.json', { schema: 1, models: ['Opus'] });
  put('a-null-tier.json', '{"schema":1,"tiers":[null]}');
  put('a-url.json', { schema: 1, agentFiles: { 'zebra quokka': `see ${'https:/'}/x.example` } });
  put('a-empty.json', { schema: 1 });
  put('a-badkey.json', { schema: 1, agentFiles: { 'zebra quokka': 'x' } });
  const pair = copyParts(DEFAULT_PARTS);
  pair.lenses.find(r => r.agents.join() === 'behaviour-lens,integrity-lens').label = 'walrus mango';
  pair.workflowGraph.offers.find(o => o.id === 'test-qa-pair').agents = ['behaviour-lens'];
  put('a-pair.json', { schema: 1, lenses: pair.lenses, workflowGraph: pair.workflowGraph });
  put('a-proto.json', '{"schema":1,"models":["Opus"],"yours":{"skills":[{"name":"a","__proto__":{"x":1}}]}}');
  for (let i = 1; i <= 20; i++) put(`g${String(i).padStart(2, '0')}.json`, { schema: 1, models: [`m${i}`] });
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  const check = k.cli(['--builder', f, '--check']);
  assert.equal(check.status, 0, check.stdout);
  const { r, text } = ownPage(t, k, f);
  const lines = findingLines(r.stdout);
  assert.deepEqual(findingLines(check.stdout), lines, 'the check and the page run print the same findings');
  assert.equal(lines.length, 9, 'one finding for each bad file, the odd name and the files past the limit');
  for (const file of ['a-bad-tiers', 'a-empty', 'a-badkey', 'a-proto', 'a-pair', 'a-url', 'a-null-tier']) {
    assert.equal(lines.filter(l => l.includes(`presets/${file}.json`)).length, 1, `exactly one finding names ${file}`);
  }
  for (const bad of ['zebra', 'quokka', 'walrus', 'mango', 'a b']) assert.ok(![r.stdout, r.stderr, check.stdout, check.stderr].some(out => out.includes(bad)), bad);
  const ids = pageLogic(text).PACT.ownPresets.map(p => p.id);
  assert.deepEqual(ids, ['a-pair', ...Array.from({ length: 9 }, (_, i) => `g${String(i + 1).padStart(2, '0')}`)]);
});

// #283 C7
test('C7: a presets folder that is a file stops nothing: one finding, no presets', t => {
  const k = kitHome(t);
  mkdirSync(join(k.home, '.pact'), { recursive: true });
  writeFileSync(k.presets, 'not a folder');
  const f = builderFile(t, GOOD, GOOD_BLOCKS);
  const one = ['FINDING presets: your presets folder could not be read; no presets were listed'];
  const check = k.cli(['--builder', f, '--check']);
  assert.equal(check.status, 0, check.stdout);
  assert.deepEqual(findingLines(check.stdout), one);
  const { r, text } = ownPage(t, k, f);
  assert.deepEqual(findingLines(r.stdout), one);
  assert.deepEqual(pageLogic(text).PACT.ownPresets, []);
  // A junction or link at the folder is not followed either.
  rmSync(k.presets);
  const elsewhere = tempDir(t, 'pact-own-elsewhere-');
  writeFileSync(join(elsewhere, 'x.json'), JSON.stringify({ schema: 1, models: ['Opus'] }));
  symlinkSync(elsewhere, k.presets, 'junction');
  const linked = k.cli(['--builder', f, '--check']);
  assert.equal(linked.status, 0, linked.stdout);
  assert.deepEqual(findingLines(linked.stdout), one);
  assert.ok(!/^LISTED/m.test(linked.stdout));
});

// #283 C3
test('C3: a personal level-3-full lands nowhere and shadows nothing', t => {
  const k = kitHome(t);
  mkdirSync(k.presets, { recursive: true });
  writeFileSync(join(k.presets, 'level-3-full.json'), JSON.stringify({ schema: 1, title: 'Fake', tiers: ONE_TIER }));
  const { text } = ownPage(t, k, builderFile(t, GOOD, GOOD_BLOCKS));
  const Lp = pageLogic(text);
  const shipped = shippedPresets(REPO, pactData(REPO)).find(p => p.id === 'level-3-full');
  assert.deepEqual(Lp.PACT.presets.find(p => p.id === 'level-3-full'), shipped);
  assert.equal(Lp.PACT.ownPresets.length, 1);
  assert.deepEqual(Lp.startState().parts.tiers, shipped.parts.tiers);
});

/** Run `expr` inside the page's script, so identity of its data holds. */
function inPage(page, expr) {
  const script = pageScript(page);
  return JSON.parse(JSON.stringify(vm.runInContext(`${script}\n;(${expr})`, vm.createContext({}))));
}

// #283 C4
test('C4: only a shipped preset\'s agent rows start ticked; the head says why for the others', () => {
  const agent = JSON.stringify({ 'a-lens': '---\nname: a-lens\n---\n' });
  const got = inPage(PAGE, `(() => {
    PACT.presets[0].agentFiles = ${agent};
    PACT.ownPresets.push({ id: PACT.presets[0].id, title: 'Mine', parts: { tiers: PACT.presets[0].parts.tiers }, models: ['Opus'], agentFiles: ${agent} });
    const shared = presetFromText(${JSON.stringify(JSON.stringify({ schema: 1, tiers: ONE_TIER, models: ['Opus'], agentFiles: JSON.parse(agent) }))}).preset;
    return { shipped: startPicks(PACT.presets[0]), own: startPicks(PACT.ownPresets[0]), shared: startPicks(shared), ownNote: takeNote(PACT.ownPresets[0]), sharedNote: takeNote(shared), shippedNote: takeNote(PACT.presets[0]) };
  })()`);
  assert.ok(got.shipped.includes('agent:a-lens'));
  assert.ok(!got.own.some(k => k.startsWith('agent:')) && got.own.includes('part:tiers') && got.own.includes('models'));
  assert.ok(!got.shared.some(k => k.startsWith('agent:')) && got.shared.includes('part:tiers') && got.shared.includes('models'));
  assert.match(got.ownNote, new RegExp(`presets/${L.PACT.presets[0].id}\\.json in your presets folder`));
  assert.match(got.sharedNote, /A shared file's agent files start unticked/);
  assert.equal(got.shippedNote, '');
});

// #283 C5
test('C5: a clone reads no presets folder, and the committed page carries an empty ownPresets', () => {
  assert.equal(personalPresetsDir(REPO), null);
  assert.deepEqual(personalPresets(REPO, pactData(REPO)), { presets: [], findings: [] });
  assert.deepEqual(L.PACT.ownPresets, []);
});

test('a builder file whose JSON escapes decode to an invisible, direction-changing or control character is refused (#327)', t => {
  const dir = tempDir(t);
  const load = (name, json) => {
    const f = join(dir, name);
    writeFileSync(f, json);
    return checkBuilder(REPO, f);
  };
  assert.deepEqual(load('good.json', '{"schema":1,"title":"plain title"}').refusals, [], 'a clean file still loads');
  assert.deepEqual(load('tab-lf.json', '{"schema":1,"agentFiles":{"mine":"---\\nname: mine\\n---\\na\\tb\\n"}}').refusals, [], 'a tab and a line feed still pass');
  for (const [name, json] of [
    ['title-rlo.json', '{"schema":1,"title":"a\\u202eb"}'],
    ['key-zwsp.json', '{"schema":1,"agentFiles":{"zebra\\u200bquokka":"x"}}'],
    ['title-cr.json', '{"schema":1,"title":"a\\rb"}'],
    ['title-tag.json', '{"schema":1,"title":"a\\udb40\\udc01b"}'],
    ['lone-surrogate.json', '{"schema":1,"title":"a\\ud800b"}'],
    ['nested-control.json', '{"schema":1,"yours":{"skills":[{"name":"a","what":"x\\u0007y"}]}}'],
  ]) {
    const r = load(name, json);
    assert.equal(r.builder, null, name);
    assert.deepEqual(r.refusals, ['the builder file holds an escaped invisible, direction-changing or control character in a key or string'], name);
  }
});

test('a shared file opened on the page whose JSON escapes decode to an invisible, direction-changing or control character is refused (#327)', () => {
  const msg = 'it holds an escaped invisible, direction-changing or control character in a key or string';
  for (const json of [
    '{"schema":1,"title":"a\\u202eb","models":["Opus"]}',
    '{"schema":1,"models":["Op\\u200bus"]}',
    '{"schema":1,"zebra\\u200b":1}',
    '{"schema":1,"title":"a\\udb40\\udc01b","models":["Opus"]}',
    '{"schema":1,"title":"a\\ud800b","models":["Opus"]}',
    '{"schema":1,"agentFiles":{"mine":"---\\nname: mine\\n---\\nx\\u0007y\\n"}}',
  ]) assert.equal(L.presetFromText(json).refuse, msg, json);
  assert.equal(L.presetFromText('{"schema":1,"agentFiles":{"mine":"---\\nname: mine\\n---\\na\\tb\\n"}}').refuse, undefined, 'a tab and a line feed still pass');
});

test('an opened file whose name holds an invisible, direction-changing or control character is shown by fixed text (#327)', () => {
  assert.equal(L.fileLabel('shared.json'), 'shared.json');
  assert.equal(L.fileLabel('caf\u00e9.json'), 'caf\u00e9.json', 'a plain accented name is kept');
  for (const name of ['a\u202ejson.exe', 'a\u200bb.json', 'a\u0007b.json', 'a\ud800b.json', 'a\udb40\udc01b.json', 'a\nb.json']) assert.equal(L.fileLabel(name), 'A shared file', JSON.stringify(name));
});

// #501 C6: the weekly limit takes Off; it saves as an explicit false, and the summary and the checks agree.
test('the weekly limit off saves "usage-pause": false, passes the checks, and the default still saves nothing', () => {
  const s = L.initialState();
  assert.equal(JSON.parse(L.buildFiles(s)[0].text).settings, undefined);
  s.usage = false;
  assert.deepEqual(JSON.parse(L.buildFiles(s)[0].text).settings, { 'usage-pause': false });
  assert.deepEqual(L.problems(s), []);
  for (const bad of [null, NaN, 'off', true, 101]) {
    s.usage = bad;
    assert.ok(L.problems(s).some(p => p.level === 'error' && p.where === 'usage-pause'), String(bad));
  }
});

// #501 C6: the Weekly limit row's chip turns the limit off and back on.
test('stub page: the Weekly limit chip turns it Off (inputs disabled, summary Off, export false) and On restores 75', async () => {
  const P = bootPage();
  openSettings(P);
  const chips = () => P.find(P.ids.settings, n => n.tag === 'button' && (n.text === 'On' || n.text === 'Off'));
  const inputs = () => P.find(P.ids.settings, n => n.tag === 'input' && n.attrs['aria-label'] === 'Weekly limit, percent');
  const summary = () => Object.values(P.ids).some(root => P.find(root, n => n.text === 'Usage pause Off').length > 0);
  assert.equal(chips()[1].text, 'On', 'the Weekly limit chip is the second, after the session limit');
  chips()[1].click();
  assert.equal(chips()[1].text, 'Off');
  assert.ok(inputs().length === 2 && inputs().every(n => n.disabled), 'slider and number disabled');
  assert.ok(summary());
  await send(P);
  assert.match(P.saved(), /"usage-pause": false/);
  chips()[1].click();
  assert.equal(chips()[1].text, 'On');
  assert.ok(inputs().length === 2 && inputs().every(n => !n.disabled && n.value === '75'), 'On restores 75');
});

// ------------------------------------------------------------ checkpoint-stops, retired (#564)

const RETIRED_FINDING = 'sets checkpoint-stops, which the pact retired; the page drops it and says so';
const RETIRED_ONLY = 'settings may hold only checkpoint-stops, setup-offer, which the pact retired';

// #564 C7: the page holds no switch: no state, no write, no check, and the retired name comes from gates/shared.mts.
test('the page holds no checkpoint-stops switch: no state, no setting written, no problem; the retired name is a datum read from the shared module', () => {
  assert.deepEqual(L.PACT.retiredSettings, ['checkpoint-stops', 'setup-offer']);
  assert.equal(L.PACT.checkpointStops, undefined);
  const s = L.initialState();
  assert.equal(s.checkpointStops, undefined);
  assert.equal(JSON.parse(L.buildFiles(s)[0].text).settings, undefined, 'no setting is written');
  assert.deepEqual(L.problems(s).filter(p => p.where === 'checkpoint-stops'), []);
});

// #564 C7: the presets and the default configuration hold no settings.
test('the six presets, the default configuration and the page\'s carried presets hold no settings', () => {
  const dir = join(REPO, 'builder', 'presets');
  const names = readdirSync(dir).filter(n => n.endsWith('.json'));
  assert.equal(names.length, 6);
  for (const name of names) assert.equal(JSON.parse(readFileSync(join(dir, name), 'utf8')).settings, undefined, name);
  assert.equal(JSON.parse(readFileSync(join(REPO, 'builder', 'default-config', 'config.json'), 'utf8')).settings, undefined);
  for (const p of L.PACT.presets) assert.equal(p.settings, undefined, p.id);
  // Taking a preset's picks offers no setting row.
  for (const p of L.PACT.presets) assert.ok(!L.presetPicks(p).some(k => k.startsWith('setting:')), p.id);
});

// #564 C7, S7.2e: a builder file whose only setting is the retired one, true or false, loads with the finding, and leaves no settings in the page data.
test('a builder file with settings checkpoint-stops true or false loads with the finding and leaves no settings in the page data', t => {
  for (const v of [true, false]) {
    const file = builderFile(t, { schema: 1, tiers: ONE_TIER, settings: { 'checkpoint-stops': v } });
    const checked = checkBuilder(REPO, file);
    assert.deepEqual(checked.refusals, []);
    assert.ok(checked.findings.includes(RETIRED_FINDING), checked.findings.join(' / '));
    const got = JSON.parse(vm.runInContext(`${pageScript(buildPage(REPO, PAGE, file))}\n;JSON.stringify({ flag: PACT.droppedRetiredSetting, own: PACT.ownSettings, state: initialState(), files: buildFiles(initialState()) })`, vm.createContext({})));
    assert.equal(got.flag, 'checkpoint-stops');
    assert.equal(got.own, undefined);
    assert.ok(!JSON.stringify(got.state).includes('checkpoint-stops') && !got.files[0].text.includes('checkpoint-stops'));
  }
  // PACT-375: the finding names each setting the file sets, and no other.
  for (const names of [['setup-offer'], ['checkpoint-stops', 'setup-offer']]) {
    const settings = Object.fromEntries(names.map(n => [n, false]));
    assert.ok(checkBuilder(REPO, builderFile(t, { schema: 1, tiers: ONE_TIER, settings })).findings.includes(RETIRED_FINDING.replace('checkpoint-stops', names.join(', '))), names.join());
    assert.equal(L.presetFromText(JSON.stringify({ schema: 1, tiers: ONE_TIER, settings })).preset.droppedRetiredSetting, names.join(', '));
  }
  // A file with no settings carries no note flag.
  const clean = vm.runInContext(`${pageScript(buildPage(REPO, PAGE, builderFile(t, { schema: 1, tiers: ONE_TIER })))}\n;JSON.stringify(PACT.droppedRetiredSetting)`, vm.createContext({}));
  assert.equal(clean, undefined);
});

// #564 S7.2e, C7: the page, handed a file that sets the key, shows the note, at boot and in the take view; handed one that doesn't, it shows none.
test('stub page: a builder file that sets checkpoint-stops shows the note at boot and in the take view, and one that does not shows none', async t => {
  const note = /which the pact retired; the page dropped it/;
  const withKey = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { schema: 1, tiers: ONE_TIER, settings: { 'checkpoint-stops': true } })) });
  assert.match(withKey.ids.output.text, note, 'the boot status carries the note');
  // PACT-375: each note names only the settings its file sets.
  assert.match(withKey.ids.output.text, /The saved file sets checkpoint-stops, which the pact retired/);
  const without = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, { schema: 1, tiers: ONE_TIER })) });
  assert.doesNotMatch(without.ids.output.text, note);
  const opened = async doc => {
    const P = bootPage();
    P.button(P.ids.actions, 'Presets').click();
    const input = P.find(P.ids.presets, n => n.tag === 'input' && n.attrs['aria-label'] === 'Open a builder file')[0];
    input.files = [{ name: 'shared.json', text: async () => JSON.stringify(doc) }];
    const before = P.ids.presets.text;
    input.listeners.change.forEach(f => f({}));
    // Opened or refused, the file redraws the presets view.
    await until(() => P.ids.presets.text !== before, 'the file is opened or refused');
    return P.ids.presets.text;
  };
  assert.match(await opened({ schema: 1, tiers: ONE_TIER, settings: { 'setup-offer': false } }), /this file set setup-offer, which the pact retired; the page dropped it/, 'the take view carries the note');
  const clean = await opened({ schema: 1, tiers: ONE_TIER });
  assert.match(clean, /Take from/, 'the take view opened');
  assert.doesNotMatch(clean, note);
});

// #564 S5.1, S5.1a, S7.2e: any other settings content is refused, in the build and in the page.
test('bad case: a builder file or a shared file whose settings hold another key, a non-boolean or no object is refused', t => {
  const refusals = settings => checkBuilder(REPO, builderFile(t, { schema: 1, settings })).refusals;
  assert.deepEqual(refusals({}), []);
  for (const bad of [{ 'usage-pause': 50 }, { 'agent-identity': true }, { 'checkpoint-stops': false, 'usage-pause': 50 }, { 'auto-compact-window': 0 }, []]) assert.deepEqual(refusals(bad), [RETIRED_ONLY], JSON.stringify(bad));
  for (const bad of ['false', 0, 1, null, [], {}]) assert.deepEqual(refusals({ 'checkpoint-stops': bad }), ['settings checkpoint-stops must be true or false'], JSON.stringify(bad));
  assert.deepEqual(checkBuilder(REPO, builderFile(t, '{"schema": 1, "settings": "off"}')).refusals, [RETIRED_ONLY]);
  assert.equal(L.presetFromText('{"schema": 1, "settings": {"usage-pause": 50}}').refuse, RETIRED_ONLY);
  assert.equal(L.presetFromText('{"schema": 1, "settings": {"checkpoint-stops": false, "agent-identity": true}}').refuse, RETIRED_ONLY);
  for (const bad of ['[]', 'null', '"off"', '1']) assert.equal(L.presetFromText(`{"schema": 1, "settings": ${bad}}`).refuse, RETIRED_ONLY, bad);
  for (const bad of ['"false"', '0', 'null', '[]']) assert.equal(L.presetFromText(`{"schema": 1, "settings": {"checkpoint-stops": ${bad}}}`).refuse, 'settings checkpoint-stops must be true or false', bad);
  // A preset in the presets folder is a builder file: a shipped one that held another key would stop the build.
  const dir = tempDir(t, 'pact-presets-');
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ schema: 1, tiers: ONE_TIER, settings: { 'usage-pause': 1 } }));
  assert.throws(() => shippedPresets(REPO, pactData(REPO), dir), new RegExp(`the preset bad\\.json is refused: ${RETIRED_ONLY}`));
});

// #564 S5.1a: a handed-in file with parts loads with the note; one whose only content is the key is refused, naming the key.
test('a shared file that sets checkpoint-stops loads with the note and no setting row; one holding only the key is refused, naming it', () => {
  const r = L.presetFromText(JSON.stringify({ schema: 1, tiers: ONE_TIER, settings: { 'checkpoint-stops': false } }));
  assert.equal(r.refuse, undefined, r.refuse);
  assert.equal(r.preset.droppedRetiredSetting, 'checkpoint-stops');
  assert.equal(r.preset.settings, undefined);
  assert.deepEqual(L.presetPicks(r.preset), ['part:tiers']);
  const only = L.presetFromText('{"schema": 1, "settings": {"checkpoint-stops": false}}');
  assert.match(only.refuse, /its only content was checkpoint-stops, which the pact retired/);
  assert.equal(only.preset, undefined);
  assert.match(L.presetFromText('{"schema": 1, "settings": {}}').refuse, /^it gives no part, models, agent files or skill sources$/);
  // A shared file's agent rows still start unticked, with the note that says so.
  const withAgent = L.presetFromText(JSON.stringify({ schema: 1, tiers: ONE_TIER, agentFiles: { 'my-reviewer': '---\nname: my-reviewer\n---\nx\n' } }));
  assert.deepEqual(inPage(PAGE, `startPicks(presetFromText(${JSON.stringify(JSON.stringify({ schema: 1, tiers: ONE_TIER, agentFiles: { 'my-reviewer': '---\nname: my-reviewer\n---\nx\n' } }))}).preset)`), ['part:tiers']);
  assert.ok(withAgent.preset);
});

// #564 S5.1a: shippedPresets and personalPresets drop the key with a flag; a personal preset whose only content was the key is left out, naming it.
test('shippedPresets and personalPresets carry no settings, flag a dropped key, and leave out a personal preset whose only content was the key', t => {
  const dir = tempDir(t, 'pact-presets-');
  writeFileSync(join(dir, 'on.json'), JSON.stringify({ schema: 1, title: 'On', tiers: ONE_TIER, settings: { 'checkpoint-stops': true } }));
  writeFileSync(join(dir, 'only.json'), JSON.stringify({ schema: 1, title: 'Only', settings: { 'checkpoint-stops': false } }));
  writeFileSync(join(dir, 'empty.json'), JSON.stringify({ schema: 1, title: 'Empty', settings: {} }));
  writeFileSync(join(dir, 'plain.json'), JSON.stringify({ schema: 1, title: 'Plain', tiers: ONE_TIER }));
  const shipped = shippedPresets(REPO, pactData(REPO), dir);
  assert.deepEqual(shipped.map((p: any) => [p.id, p.settings, p.droppedRetiredSetting]), [['empty', undefined, undefined], ['on', undefined, 'checkpoint-stops'], ['only', undefined, 'checkpoint-stops'], ['plain', undefined, undefined]]);
  const own = personalPresets(REPO, pactData(REPO), dir);
  assert.deepEqual(own.presets.map(p => [p.id, p.settings, p.droppedRetiredSetting]), [['on', undefined, 'checkpoint-stops'], ['plain', undefined, undefined]]);
  assert.deepEqual(own.findings, [
    'presets/empty.json: left out: it gives no part, models, agent files or skill sources',
    'presets/on.json: ' + RETIRED_FINDING,
    'presets/only.json: left out: it gives no part, models, agent files or skill sources (its only content was checkpoint-stops, which the pact retired)',
  ]);
});

// #564 S5.1a, S7.2e: saving over a builder file that still holds settings writes a file with no settings key.
test('saving over a builder file that holds a settings key writes a file with no settings key, even when nothing else changed', () => {
  const s = L.startState();
  const over = L.builderWith(JSON.stringify({ schema: 1, tiers: ONE_TIER, settings: { 'checkpoint-stops': false } }), s);
  assert.equal(over.skip, undefined);
  const doc = JSON.parse(over.text);
  assert.equal(doc.settings, undefined);
  assert.equal(doc.tiers, undefined, 'a part that matches the default goes (PACT-169)');
  // A file holding only the key is rewritten too, rather than skipped as "nothing to save".
  const onlyKey = L.builderWith('{"schema": 1, "settings": {"checkpoint-stops": true}}', s);
  assert.equal(onlyKey.skip, undefined);
  assert.equal(JSON.parse(onlyKey.text).settings, undefined);
  // A new file, or one with no settings, never gains one.
  assert.deepEqual(JSON.parse(L.builderWith(null, s).text), { schema: 1, base: 'default' }, 'a new file holds the base alone (PACT-169 C7)');
  assert.equal(JSON.parse(L.builderWith('{"schema": 1, "tiers": []}', s).text).settings, undefined);
});

// #PACT-142 C1, C2, C4, and PACT-160 (Website is a default playbook, with no half-pair warning): multi-workflow playbooks schema, routing index, Social Media Post compilation, validation bounds, and upgrade compatibility.
test('PACT-142: DEFAULT_PARTS.playbooks compiles routing index and deterministic playbooks, enforcing bounds, reserved Windows stems, kind-aware offers, and upgradePaths', async t => {
  assert.equal(Array.isArray(DEFAULT_PARTS.playbooks), true);
  assert.deepEqual(DEFAULT_PARTS.playbooks.map(w => [w.id, Boolean(w.default), w.kind]), [
    ['software-delivery', true, 'coding'],
    ['social-media-post', false, 'general'],
    ['website', false, 'general'],
    ['article', false, 'general'],
  ]);
  assert.deepEqual(partsProblems(DEFAULT_PARTS), []);

  const compiled = compileParts(DEFAULT_PARTS);
  assert.deepEqual(compiled.workflow.split('\n'), [
    '| Workflow | When to use | Playbook |',
    '| --- | --- | --- |',
    '| Software Delivery (default) | Code changes, specs, fixes, refactors, docs, or tests | `~/.pact/workflows/software-delivery.md` |',
    '| Social Media Post | Social posts, threads, carousels, and visual copy | `~/.pact/workflows/social-media-post.md` |',
    '| Website | Designing or redesigning a website, page or section, with its copy and metadata; not app screens or bugs | `~/.pact/workflows/website.md` |',
    "| Article | An article, essay or longer blog post under its writer's name, new or reworked; not social posts, sales pages or documentation | `~/.pact/workflows/article.md` |",
  ]);

  const books = compilePlaybooks(DEFAULT_PARTS);
  assert.deepEqual(books.map(b => b.id), ['software-delivery', 'social-media-post', 'website', 'article']);
  const social = books.find(b => b.id === 'social-media-post').text;
  assert.equal(social, compilePlaybook(DEFAULT_PARTS.playbooks[1], DEFAULT_PARTS));
  assert.ok(social.endsWith('\n'));
  for (const needle of [
    '# Social Media Post',
    '## Stages',
    'Brief & Angle',
    'Draft & Visual',
    'Polish & Check',
    'Publish',
    '`social`: used',
    'seo-audit',
    'copywriting',
    'impeccable',
    'humanizer',
    '/pact:banish',
    '`reader-lens`',
    '## Optional skill packs',
    'coreyhaines31/marketingskills',
    'pbakaus/impeccable',
    '| Stage | Quick | Standard | Thorough | Sensitive route | Lenses offered, and when | Skills, and when | Other ways out |',
  ]) assert.ok(social.includes(needle), `missing ${needle}`);
  assert.ok(!social.includes('social-content'), 'the pack renamed social-content to social');

  // PACT-374 C9: when each playbook offers the security pair.
  const pairs = i => DEFAULT_PARTS.playbooks[i].graph.offers.filter(o => o.on && ['adversarial-lens', 'data-lens'].every(a => o.agents.includes(a))).map(o => `${o.stage}: ${o.when}`);
  assert.deepEqual(pairs(1), ['polish-and-check: sensitive', 'polish-and-check: sensitive-declined']);
  assert.deepEqual(pairs(2), ['check: sensitive-declined']);
  assert.deepEqual(pairs(3), ['draft: sensitive-declined']);

  // skipAt precedes cells overrides cleanly.
  const skipped = copyParts(DEFAULT_PARTS);
  skipped.playbooks[1].graph.stages[0].skipAt = ['quick'];
  const skippedText = compileWorkflowGraph(skipped.playbooks[1].graph, skipped);
  assert.match(skippedText, /\| Brief & Angle \| skipped \| short brief \+ target keywords \|/);

  // Invalid playbook bounds, Windows reserved stems, byte cap, and kind-aware half-pair warning.
  const badErrs = mut => {
    const p = copyParts(DEFAULT_PARTS);
    mut(p);
    return partsProblems(p);
  };
  assert.ok(badErrs(p => (p.playbooks[1].id = 'con')).some(f => f.level === 'error' && f.part === 'workflow' && /reserved/i.test(f.text)));
  assert.ok(badErrs(p => (p.playbooks[1].id = 'a'.repeat(65))).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => (p.playbooks[1].name = 'x'.repeat(61))).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => (p.playbooks[1].when = 'x'.repeat(301))).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => {
    const s0 = p.playbooks[1].graph.skills[0];
    p.playbooks[1].graph.skills = Array.from({ length: 40 }, (_, i) => ({ ...s0, id: `sk-${i}`, words: 'w'.repeat(290) }));
    for (let i = 0; i < 6; i++) p.playbooks[1].graph.stages.push({ id: `ex-${i}`, name: `Extra ${i}`, text: 't'.repeat(290), model: 'plan', skipAt: [] });
  }).some(f => f.level === 'error' && f.part === 'workflow' && /16384/.test(f.text)));
  assert.ok(badErrs(p => (p.playbooks[0].default = false)).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => (p.playbooks = [])).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => (p.playbooks = Array.from({ length: 13 }, (_, i) => ({ ...copyParts(DEFAULT_PARTS.playbooks[1]), id: `w-${i}`, default: i === 0 })))).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => p.playbooks.push({ ...copyParts(DEFAULT_PARTS.playbooks[1]), default: false })).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => (p.playbooks[1].default = true)).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => (p.playbooks[1].kind = 'unknown')).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => (p.playbooks[1].when = 'a | b')).some(f => f.level === 'error' && f.part === 'workflow'));
  assert.ok(badErrs(p => {
    const s0 = p.playbooks[1].graph.skills[0];
    p.playbooks[1].graph.skills = Array.from({ length: 35 }, (_, i) => ({ ...s0, id: `sk-${i}`, words: 'é'.repeat(200) }));
    for (let i = 0; i < 6; i++) p.playbooks[1].graph.stages.push({ id: `ex-${i}`, name: `Extra ${i}`, text: 'é'.repeat(200), model: 'plan', skipAt: [] });
  }).some(f => f.level === 'error' && f.part === 'workflow' && /16384/.test(f.text)), 'UTF-8 byte cap beats .length');
  // A coding playbook offering reader-lens alone warns, while general playbook social-media-post does not.
  const codingWarn = badErrs(p => p.playbooks.push({ ...copyParts(DEFAULT_PARTS.playbooks[1]), id: 'coding-extra', name: 'Coding Extra', default: false, kind: 'coding' }));
  assert.ok(codingWarn.some(f => f.level === 'warn' && /half of/.test(f.text)));
  // Content policy walks playbook fields, stage cells/sensitiveText, name, and skillPacks.
  const urlParts = copyParts(DEFAULT_PARTS);
  urlParts.playbooks[1].name = 'Post https://example.test/name';
  urlParts.playbooks[1].when = 'https://example.test/post';
  urlParts.playbooks[1].skillPacks = ['https://example.test/pack'];
  urlParts.playbooks[1].graph.stages[0].sensitiveText = 'https://example.test/check';
  assert.equal(partsTexts(urlParts).filter(([, t]) => /https:\/\/example\.test/.test(t)).length, 4);

  // upgradeParts preserves legacy workflowGraph-only files and trims deleted tiers from cells/skipAt/offers.
  const legacy = copyParts(DEFAULT_PARTS);
  delete legacy.playbooks;
  legacy.workflowGraph.stages[0].text = 'Custom Plan';
  const upgraded = upgradeParts(legacy, { hasPlaybooks: false });
  assert.deepEqual(upgraded.playbooks.map(w => w.id), ['software-delivery', 'social-media-post', 'website', 'article']);
  assert.equal(upgraded.playbooks[0].graph.stages[0].text, 'Custom Plan');

  const twoTiers = copyParts(DEFAULT_PARTS);
  twoTiers.tiers = twoTiers.tiers.slice(1);
  twoTiers.playbooks[1].graph.stages[0].skipAt = ['quick'];
  twoTiers.playbooks[1].graph.offers.push({ id: 'o-tier', stage: 'brief-and-angle', when: 'tiers', tiers: ['quick', 'standard'], words: '', agents: ['reader-lens'], on: true });
  const trimmed = upgradeParts(twoTiers, { hasPlaybooks: true });
  assert.equal(trimmed.playbooks[1].graph.stages[0].cells.quick, undefined);
  assert.deepEqual(trimmed.playbooks[1].graph.stages[0].skipAt, []);
  assert.deepEqual(trimmed.playbooks[1].graph.offers.at(-1).tiers, ['standard']);

  // Scriptorium VM & stub UI multi-playbook plumbing: buildFiles, builderWith, takePreset, loadBuilder, holds.playbooks.
  const st = L.startState();
  st.parts.playbooks[1].when = 'Launches and threads';
  const savedFiles = L.buildFiles(st);
  const cfgDoc = JSON.parse(savedFiles.find(x => x.path === 'config.json').text);
  assert.deepEqual(cfgDoc.workflows, [{ id: 'social-media-post', file: 'workflow-social-media-post.md' }]);
  assert.ok(savedFiles.some(x => x.path === 'blocks/workflow-social-media-post.md' && x.text.includes('Launches and threads')));
  const builderDoc = JSON.parse(L.builderWith(null, st).text);
  assert.equal(builderDoc.playbooks.length, 4);
  assert.equal(builderDoc.playbooks[1].when, 'Launches and threads');
  const loaded = checkBuilder(REPO, builderFile(t, { schema: 1, playbooks: builderDoc.playbooks }));
  assert.deepEqual(loaded.refusals, []);
  assert.equal(loaded.builder.ownParts.playbooks[1].when, 'Launches and threads');
  const taken = L.initialState();
  const shared = L.presetFromText(JSON.stringify({ schema: 1, playbooks: builderDoc.playbooks })).preset;
  assert.ok(shared && shared.parts.playbooks);
  L.takePreset(taken, shared, ['part:playbooks']);
  assert.equal(taken.parts.playbooks[1].when, 'Launches and threads');
  assert.equal(taken.parts.workflowGraph.stages[0].name, 'Plan');
  const P = bootPage();
  P.button(P.ids.actions, 'Presets').click();
  const fileIn = P.find(P.ids.presets, n => n.tag === 'input' && n.attrs['aria-label'] === 'Open a builder file')[0];
  fileIn.files = [{ name: 'pb.json', text: async () => JSON.stringify({ schema: 1, playbooks: builderDoc.playbooks }) }];
  fileIn.listeners.change.forEach(f => f({}));
  await until(() => /4 playbooks/.test(P.ids.presets.text), 'the file is read');
  assert.match(P.ids.presets.text, /Social Media Post: Launches and threads/);
});

// PACT-513: a playbook's notes, its own text below the stage table.
const NOTES = '## My rules\n\n- Read it aloud.\n\n| Say | Do |\n| --- | --- |\n| "Lost" | cut |';
const ownPlaybook = (over = {}) => ({ ...copyParts(DEFAULT_PARTS.playbooks[1]), id: 'mine', name: 'Mine', notes: NOTES, ...over });
const withOwn = (over = {}) => [...copyParts(DEFAULT_PARTS.playbooks), ownPlaybook(over)];

test('PACT-513 C2: notes compile between the stage table and the skill packs, and a playbook without them compiles as before', () => {
  const without = ownPlaybook();
  delete without.notes;
  const plain = compilePlaybook(without, DEFAULT_PARTS);
  const packs = '\n\n## Optional skill packs\n';
  assert.equal(plain.split(packs).length, 2, 'the control: one skill packs section');
  assert.equal(compilePlaybook(ownPlaybook(), DEFAULT_PARTS), plain.replace(packs, () => `\n\n${NOTES}${packs}`));
  const noPacks = ownPlaybook();
  delete noPacks.skillPacks;
  assert.ok(compilePlaybook(noPacks, DEFAULT_PARTS).endsWith(` |\n\n${NOTES}\n`));
});

test('PACT-513 C3: bad notes are refused: empty, a carriage return, a blank first or last line, or the sensitive-work paragraph; the content policy refuses a web address', t => {
  const problems = notes => partsProblems({ ...copyParts(DEFAULT_PARTS), playbooks: withOwn({ notes }) }).filter(f => f.level === 'error');
  assert.deepEqual(problems(NOTES), []);
  for (const [notes, says] of [
    ['', /playbook mine: notes must be text/],
    [['x'], /playbook mine: notes must be text/],
    ['a\r\nb', /playbook mine: notes must be text/],
    ['\na', /playbook mine: notes must be text/],
    ['a\n ', /playbook mine: notes must be text/],
    ['**Sensitive work:** mine.', /playbook mine: notes must not open a "Sensitive work" paragraph/],
    // The pact's exact paragraph, as someone copying an installed playbook would paste it.
    [`${NOTES}\n\n${compileParts(DEFAULT_PARTS).sensitive}`, /playbook mine: notes must not open a "Sensitive work" paragraph/],
  ] satisfies [any, RegExp][]) {
    const found = problems(notes);
    assert.ok(found.some(f => f.part === 'workflow' && says.test(f.text)), `${JSON.stringify(notes)}: ${JSON.stringify(found)}`);
  }
  const r = checkBuilder(REPO, builderFile(t, { ...GOOD, playbooks: withOwn({ notes: `See ${'https:/'}/x.example` }) }, GOOD_BLOCKS));
  assert.ok(r.refusals.some(m => /^playbook 5: holds text the page's content policy refuses/.test(m)), JSON.stringify(r.refusals));
});

test('PACT-513 C4: a playbook of your own with notes comes out of a builder file, the page and a save byte for byte', t => {
  const file = builderFile(t, { ...GOOD, playbooks: withOwn() }, GOOD_BLOCKS);
  assert.deepEqual(checkBuilder(REPO, file).refusals, []);
  const own = pageLogic(buildPage(REPO, PAGE, file));
  const s = own.initialState();
  const block = own.buildFiles(s).find(f => f.path === 'blocks/workflow-mine.md');
  assert.equal(block?.text, compilePlaybook(ownPlaybook(), s.parts));
  assert.ok(block.text.includes(`\n\n${NOTES}\n\n`));
  assert.equal(JSON.parse(own.builderWith(null, s).text).playbooks.find(pb => pb.id === 'mine').notes, NOTES);
});

test('PACT-513 C5: a builder file or own preset whose playbooks leave out a shipped one gets a finding and still passes', t => {
  const pact = pactData(REPO);
  const without = (...ids) => copyParts(DEFAULT_PARTS.playbooks).filter(pb => !ids.includes(pb.id));
  const LEFT_OUT = /playbooks leaves out (\S+), .*copy its entry from DEFAULT_PARTS in builder\/parts\.mjs/;
  const leftOut = findings => findings.flatMap(m => LEFT_OUT.exec(m)?.[1] ?? []);
  const check = doc => {
    const r = loadBuilder(builderFile(t, { ...GOOD, ...doc }, GOOD_BLOCKS), pact);
    assert.deepEqual(r.refusals, []);
    return leftOut(r.findings);
  };
  assert.deepEqual(check({ playbooks: without('article') }), ['article']);
  assert.deepEqual(check({ playbooks: without('website', 'article') }), ['website', 'article']);
  assert.deepEqual(check({ playbooks: without() }), []);
  assert.deepEqual(check({}), []);
  const dir = tempDir(t);
  writeFileSync(join(dir, 'three.json'), JSON.stringify({ schema: 1, playbooks: without('article') }));
  const own = personalPresets(REPO, pact, dir);
  assert.deepEqual(own.presets.map(p => p.id), ['three']);
  assert.deepEqual(leftOut(own.findings), ['article']);
});

// PACT-143 C1: Everyday vs Advanced header grouping, single-purpose Inspect panel, #skills dialog, and distilled TOUR_TEXT.
test('PACT-143 C1: Everyday vs Advanced grouping, Inspect-only panel, Skills dialog, and multi-playbook tour', async t => {
  const P = bootPage();
  const findGroup = label => P.find(P.ids.actions, n => n.attrs.role === 'group' && n.attrs['aria-label'] === label)[0];
  const everyday = findGroup('Everyday');
  const advanced = findGroup('Advanced');
  assert.ok(everyday, 'Everyday group renders in header');
  assert.ok(advanced, 'Advanced group renders in header');
  assert.equal(advanced.hidden, true, 'Advanced group starts collapsed');
  const advToggle = P.button(P.ids.actions, 'Advanced');
  assert.equal(advToggle.attrs['aria-expanded'], 'false');
  assert.deepEqual(
    P.find(everyday, n => n.tag === 'button').map(n => n.text),
    ['Skills', 'Commands', 'Presets'],
    'Everyday group opens Skills, Commands, and Presets dialogs only; un-scanned Skills shows no false-alarm count',
  );
  assert.deepEqual(
    P.find(advanced, n => n.tag === 'button').map(n => n.text),
    ['Settings', 'Agents', 'The pact'],
    'Advanced collapses to the three core dialogs with no redundant duplicates',
  );
  advToggle.click();
  assert.equal(advToggle.attrs['aria-expanded'], 'true');
  assert.equal(advanced.hidden, false);
  advToggle.click();
  assert.equal(advToggle.attrs['aria-expanded'], 'false');
  assert.equal(advanced.hidden, true);

  const summaryOpen = (root, title) => P.find(root, n => n.tag === 'details' && P.find(n, c => c.tag === 'summary' && c.text === title).length > 0)[0];
  P.button(P.ids.actions, 'Commands').click();
  assert.equal(P.ids.settings.attrs.open, '');
  assert.equal(summaryOpen(P.ids.settings, 'Pact commands').open, true, 'Commands deep-jump opens Pact commands');
  P.button(P.ids.actions, 'Settings').click();
  assert.deepEqual(P.find(P.ids.settings, n => n.tag === 'h3').map(n => n.text), ['Usage limits']);

  // #wf-panel keeps a static non-interactive Inspect header (no fake single tab; Preview and Skills live in dialogs).
  assert.equal(
    P.find(P.ids.wf, n => n.attrs.role === 'tab').length,
    0,
    'side panel uses a static header instead of a single fake clickable tab',
  );
  const panelHead = P.find(P.ids.wf, n => cardClasses(n).includes('wf-panel-head'))[0];
  assert.ok(panelHead && panelHead.text.includes('Inspect'), 'static Inspect header is present');
  assert.equal(P.find(P.ids.wf, n => n.attrs.id === 'wf-tab-preview' || n.attrs.id === 'wf-tab-skills').length, 0);

  // Everyday -> Skills opens #skills dialog cleanly, showing neutral unscanned info (no alarmist caution banner).
  P.button(P.ids.actions, 'Skills').click();
  assert.equal(P.ids.skills.attrs.open, '');
  assert.match(P.ids.skills.text, /\/pact:scriptorium/);
  assert.match(P.ids.skills.text, /unscanned/i);
  assert.equal(P.find(P.ids.skills, n => String(n.className).includes('vl-callout--caution')).length, 0, 'unscanned default page emits no amber caution banner');
  assert.equal(P.find(P.ids.skills, n => / on or off$/.test(n.attrs['aria-label'])).length, 0);

  // Build with a scanned yours inventory: header badge deduplicates repeats, live-syncs #skills dialog on canvas/Settings toggles, and Select closes dialog & inspects node.
  const scannedDoc = {
    schema: 1,
    title: 'Scanned builder',
    yours: { skills: [{ name: 'grill-with-docs', description: 'Grill' }], commands: [] },
  };
  const scannedHtml = buildPage(REPO, PAGE, builderFile(t, scannedDoc));
  const L2 = pageLogic(scannedHtml);
  assert.equal(L2.inventoryKnown(), true);
  const P2 = bootPage({ page: scannedHtml });
  const skillsBtn = () => P2.find(P2.ids.actions, n => n.tag === 'button' && n.text.startsWith('Skills'))[0];
  const totalNonInstalled = L2.startState().parts.workflowGraph.skills.filter(k => k.on !== false && k.skill !== 'grill-with-docs' && k.skill !== '/pact:banish').length;
  const m1 = /^Skills \((\d+) missing\)$/.exec(skillsBtn().text);
  assert.ok(m1 && Number(m1[1]) > 0 && Number(m1[1]) < totalNonInstalled, `expected deduplicated scanned missing count < ${totalNonInstalled}, got: ${skillsBtn().text}`);
  const sendBtn = P2.button(P2.ids.actions, 'Send to your agent');
  await send(P2);
  assert.equal(P2.button(P2.ids.actions, 'Send to your agent'), sendBtn, 'Send to your agent keeps its connected button element on renderOutput');

  P2.button(P2.ids.actions, 'Skills').click();
  assert.equal(P2.ids.skills.attrs.open, '');
  assert.match(P2.ids.skills.text, /Installed/);
  assert.match(P2.ids.skills.text, /Missing/);
  const smDetails = summaryOpen(P2.ids.skills, 'Social Media Post');
  assert.ok(smDetails && !smDetails.open, 'secondary playbook sits collapsed under Skills disclosure');
  assert.match(smDetails.text, /Optional skill packs:.*coreyhaines31\/marketingskills/);
  const eagleCard = P2.find(P2.ids.wf, n => String(n.className).split(' ').includes('wf-skill') && n.dataset.id === 'plan-eagle-eye')[0];
  const eagleSw = P2.find(eagleCard, n => / on or off$/.test(n.attrs['aria-label']))[0];
  eagleSw.click();
  const afterCardOff = /^Skills \((\d+) missing\)$/.exec(skillsBtn().text);
  assert.equal(Number(afterCardOff[1]), Number(m1[1]) - 1, 'canvas switch decrements missing count');
  assert.match(P2.ids.skills.text, /\(switched off\)/, 'toggling canvas skill switch refreshes open Skills dialog');
  eagleSw.click();

  // Select jump on another playbook skill closes #skills dialog, switches active playbook, focuses target card (without async close stealing focus back), and opens Inspect on that node.
  const copyRow = P2.find(P2.ids.skills, n => String(n.className).includes('wf-skill-row') && n.text.includes('copywriting'))[0];
  const proto2 = Object.getPrototypeOf(P2.ids.skills);
  const origFocus2 = proto2.focus;
  const focused2 = [];
  proto2.focus = function () { focused2.push(this); };
  try {
    P2.button(copyRow, 'Select').click();
    assert.equal(P2.ids.skills.attrs.open, undefined, 'Select jump closes #skills dialog');
    assert.equal(P2.ids.skills.dataset.noReturnFocus, '1', 'Select marks dialog so async close event will not return focus to Skills button');
    assert.ok(cardClasses(focused2.at(-1)).includes('wf-skill'), 'focusNode moves focus to selected canvas skill card');
    (P2.ids.skills.listeners.close || []).forEach(f => f({}));
    assert.equal(P2.ids.skills.dataset.noReturnFocus, undefined, 'close listener consumes noReturnFocus flag');
    assert.ok(cardClasses(focused2.at(-1)).includes('wf-skill'), 'async dialog close preserves focus on canvas node');
  } finally {
    proto2.focus = origFocus2;
  }
  const pbSelect = P2.find(P2.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'Active playbook')[0];
  assert.equal(pbSelect.value, 'social-media-post', 'Select jump switches to secondary playbook');
  const inspectPanel2 = P2.find(P2.ids.wf, n => n.attrs.id === 'wf-tabpanel-inspect')[0];
  assert.equal(inspectPanel2.hidden, false);
  assert.match(inspectPanel2.text, /Draft & Visual/);
  assert.ok(P2.find(inspectPanel2, n => n.tag === 'input' && n.value === 'copywriting').length === 1);

  // Toggle /pact:banish off in Settings on Social Media Post and verify header count + reopened Skills dialog update immediately.
  const beforeSwitch = /^Skills \((\d+) missing\)$/.exec(skillsBtn().text);
  assert.ok(beforeSwitch, `Social Media Post missing count should render, got: ${skillsBtn().text}`);
  P2.button(P2.ids.actions, 'Commands').click();
  const banishBox = P2.find(P2.ids.settings, n => n.tag === 'input' && n.attrs['aria-label'] === '/pact:banish')[0];
  banishBox.checked = false;
  banishBox.listeners.change.forEach(f => f({}));
  const afterBanishOff = /^Skills \((\d+) missing\)$/.exec(skillsBtn().text);
  assert.equal(Number(afterBanishOff[1]), Number(beforeSwitch[1]) + 1, 'disabling /pact:banish increments active missing count');
  P2.button(P2.ids.actions, 'Skills').click();
  assert.match(P2.find(P2.ids.skills, n => String(n.className).includes('wf-skill-row') && n.text.includes('/pact:banish'))[0].text, /Missing/);

  // Positive data-vl-tour-text reflects multi-playbook canvas and distilled navigation.
  const zoomTour = P.find(P.ids.wf, n => String(n.className).split(' ').includes('wf-zoom'))[0].attrs['data-vl-tour-text'];
  const panelTour = P.find(P.ids.wf, n => n.attrs.id === 'wf-panel')[0].attrs['data-vl-tour-text'];
  assert.match(zoomTour, /active playbook/i);
  assert.match(panelTour, /Skills.*Commands.*Advanced/);

  // Adding nodes from library (addNode) works without error across Stage and Skill items, and multiple unwired skills do not get stage order prefixes.
  const libSkill = () => P.find(P.ids.wf, n => cardClasses(n).includes('wf-lib') && n.text.includes('Skill'))[0];
  const libStage = () => P.find(P.ids.wf, n => cardClasses(n).includes('wf-lib') && n.text.includes('Stage'))[0];
  const beforeCount = P.find(P.ids.wf, n => cardClasses(n).includes('wf-node')).length;
  libStage().click();
  libSkill().click();
  libSkill().click();
  const afterNodes = P.find(P.ids.wf, n => cardClasses(n).includes('wf-node'));
  assert.equal(afterNodes.length, beforeCount + 3, 'library clicks add Stage and Skill nodes cleanly without addNode errors');
  const unwiredSkills = P.find(P.ids.wf, n => cardClasses(n).includes('wf-skill') && String(n.dataset.id || '').startsWith('skill-'));
  assert.equal(unwiredSkills.length, 2);
  assert.ok(unwiredSkills.every(c => !/^\d+ · skill/.test(c.text)), 'unwired skills omit stage run-order prefixes');
  const undo = () => P.find(P.ids.wf, n => n.tag === 'button' && n.attrs['aria-label'] === 'Undo')[0];
  undo().click();
  undo().click();
  undo().click();
});

// PACT-143 C2: Dismissible orientation strip, 3-step guide, chat callout, focus handoff, and #427 zero-storage compliance.
test('PACT-143 C2: dismissible orientation strip with 3-step guide, chat callout, focus restore, and zero localStorage', () => {
  const P = bootPage();
  const focusCalls = [];
  Object.getPrototypeOf(P.ids.orient).focus = function () { focusCalls.push(this); };
  assert.equal(P.ids.orient.hidden, false);
  assert.match(P.ids.orient.text, /Pick a workflow/);
  assert.match(P.ids.orient.text, /Check Skills & trace/);
  assert.match(P.ids.orient.text, /Send & dry-run/);
  assert.match(P.ids.orient.text, /~\/\.pact\/blocks\//);
  assert.match(P.ids.orient.text, /\/pact:help/);

  const dismissBtn = P.find(P.ids.orient, n => n.tag === 'button' && n.attrs['aria-label'] === 'Dismiss orientation guide')[0];
  assert.ok(dismissBtn);
  dismissBtn.click();
  assert.equal(P.ids.orient.hidden, true);
  const showGuide = () => P.button(P.ids.wf, 'Show guide');
  assert.ok(showGuide() && showGuide().hidden === false, 'Show guide appears in canvas bar when dismissed');
  assert.equal(focusCalls.at(-1), showGuide(), 'focus transfers to Show guide on dismiss');

  // Switching simulation tier chips inside #wf-bar must preserve Show guide.
  P.button(P.ids.wf, 'quick').click();
  assert.ok(showGuide() && showGuide().hidden === false, 'renderSim preserves Show guide across tier toggles');

  showGuide().click();
  assert.equal(P.ids.orient.hidden, false);
  assert.equal(showGuide(), undefined, 'Show guide removes/hides when orientation restored');
  assert.equal(focusCalls.at(-1), P.find(P.ids.orient, n => n.tag === 'button' && n.attrs['aria-label'] === 'Dismiss orientation guide')[0], 'focus returns to Dismiss');
  assert.match(PAGE, /<header class="brand-head[^"]*">[\s\S]*<section class="wf-orient" id="orient"[^>]*><\/section>\s*<section class="wf" id="wf">/);
  assert.match(PAGE, /@media \(max-width: 1000px\), \(max-height: 720px\) \{ \.page \{ height: auto;[^}]*overflow: visible; \} \}/);
  assert.deepEqual(pageProblems(PAGE), []);
});

// PACT-143 C3: Plain-English runPreview(), skillRunKind() highlighting, and inline Table / Step-by-step toggle.
test('PACT-143 C3: runPreview and skillRunKind resolve stageCell overrides, conditional offers, and inline Step-by-step view', async t => {
  const s = L.initialState();
  const quick = L.runPreview(s, 'software-delivery', 'quick', false);
  assert.equal(quick.playbook.id, 'software-delivery');
  assert.equal(quick.playbook.source, '~/.pact/workflows/software-delivery.md');
  assert.equal(quick.effTierId, 'quick');
  const qDesign = quick.steps.find(x => x.stage.id === 'design');
  assert.equal(qDesign.skipped, true);
  assert.equal(qDesign.modelText, 'skipped');
  assert.ok(qDesign.skills.every(k => k.state === 'inactive') && qDesign.offers.every(o => o.state === 'inactive') && qDesign.links.length === 0);
  const qTest = quick.steps.find(x => x.stage.id === 'test');
  assert.equal(qTest.offers.find(o => o.id === 'test-security-backstop').state, 'conditional', 'sensitive-declined is conditional when route is false');

  const routePreview = L.runPreview(s, 'software-delivery', 'quick', true);
  assert.equal(routePreview.effTierId, 'thorough', 'sensitive route escalates effective tier');
  const rTest = routePreview.steps.find(x => x.stage.id === 'test');
  assert.equal(rTest.offers.find(o => o.id === 'test-security-backstop').state, 'inactive', 'sensitive-declined hides when route is true');
  assert.equal(rTest.offers.find(o => o.id === 'test-security-pair').state, 'active', 'when:sensitive offer activates when route is true');

  // skillRunKind highlights both unconditional used/offered skills and conditional words / sensitive-declined skills.
  const presetGraph = JSON.parse(readFileSync(join(REPO, 'builder', 'presets', 'level-3-full.json'), 'utf8')).workflowGraph;
  const sPreset = { ...s, parts: { ...s.parts, workflowGraph: presetGraph, playbooks: s.parts.playbooks.map((pb, i) => (i === 0 ? { ...pb, graph: presetGraph } : pb)) } };
  const planSkills = presetGraph.skills.filter(k => k.stage === 'plan');
  const designSkill = presetGraph.skills.find(k => k.stage === 'design');
  const grillSkill = planSkills.find(k => k.id === 'plan-grill-with-docs');
  const eagleSkill = planSkills.find(k => k.id === 'plan-eagle-eye');
  assert.equal(L.skillRunKind(sPreset, 'plan', grillSkill, 'standard', false), 'used');
  assert.equal(L.skillRunKind(sPreset, 'plan', grillSkill, 'quick', false), null, 'quick excludes tiers without quick');
  assert.equal(L.skillRunKind(sPreset, 'plan', grillSkill, 'quick', true), 'used', 'sensitive route escalates quick to thorough');
  assert.equal(L.skillRunKind(sPreset, 'design', designSkill, 'quick', false), null, 'skipped stage yields null');
  assert.equal(L.skillRunKind(sPreset, 'plan', eagleSkill, 'quick', false), 'offered', 'conditional words skill still pulses as offered during Run it through');
  assert.equal(L.skillRunKind(sPreset, 'plan', { ...eagleSkill, when: 'sensitive-declined' }, 'standard', false), 'offered');
  assert.equal(L.skillRunKind(sPreset, 'plan', { ...eagleSkill, when: 'sensitive-declined' }, 'standard', true), null);
  assert.equal(L.skillRunKind(sPreset, 'plan', { ...eagleSkill, on: false }, 'standard', false), null);
  const smStd = L.runPreview(s, 'social-media-post', 'standard', false);
  assert.equal(smStd.steps.length, 4);
  assert.equal(smStd.steps[0].modelText, (DEFAULT_PARTS.playbooks[1].graph.stages[0] as any).cells.standard);
  const totalSmSkills = smStd.steps.reduce((acc, st) => acc + st.skills.filter(k => k.state === 'conditional').length, 0);
  assert.equal(totalSmSkills, 7, 'all 7 when:words skills appear as conditional in Social Media Post preview');
  assert.ok(smStd.steps.some(st => st.offers.some(o => o.state === 'conditional' && o.agents.includes('reader-lens'))));
  assert.ok(smStd.steps.some(st => st.links.some(l => /Brief & Angle/.test(l))));
  const smSkill0 = (DEFAULT_PARTS.playbooks[1].graph as any).skills[0];
  assert.equal(L.skillRunKind(s, smSkill0.stage, smSkill0, 'standard', false, 'social-media-post'), 'offered');
  const smRoute = L.runPreview(s, 'social-media-post', 'quick', true);
  assert.equal(smRoute.steps[0].modelText, (DEFAULT_PARTS.playbooks[1].graph.stages[0] as any).sensitiveText);

  // Clicking sensitive route on #wf-bar keeps single active fill cleanly on the route chip (not competing with base tier chip).
  // The page's run waits on its own timers; the clock is mocked before the page takes setTimeout, and the test moves it (PACT-319).
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const P = bootPage();
  assert.equal(P.button(P.ids.wf, 'Preview'), undefined, 'redundant #wf-bar Preview button is removed');
  assert.equal(P.ids.preview, undefined, 'redundant #preview dialog is removed');
  const barChip = lbl => P.find(P.ids.wf, n => n.tag === 'button' && n.text === lbl)[0];
  assert.ok(cardClasses(barChip('standard')).includes('vl-tool-chip--on'));
  barChip('on the sensitive route').click();
  assert.ok(cardClasses(barChip('on the sensitive route')).includes('vl-tool-chip--on'));
  assert.ok(!cardClasses(barChip('standard')).includes('vl-tool-chip--on'), 'overridden base tier steps down visually while sensitive route is active');
  barChip('on the sensitive route').click();

  // #wf-table toggles cleanly between Table and Step-by-step views, driven live by #wf-bar and canvas edits.
  const wfTable = P.find(P.ids.wf, n => n.attrs.id === 'wf-table')[0];
  assert.equal(P.button(wfTable, 'Table').attrs['aria-pressed'], 'true');
  assert.equal(P.button(wfTable, 'Step-by-step').attrs['aria-pressed'], 'false');
  P.button(wfTable, 'Step-by-step').click();
  assert.equal(P.button(wfTable, 'Step-by-step').attrs['aria-pressed'], 'true');
  assert.ok(P.find(wfTable, n => n.tag === 'ol' && String(n.className).includes('wf-trace')).length === 1);
  assert.match(wfTable.text, /behaviour-lens, integrity-lens/);
  const qaCond = P.find(P.ids.wf, n => String(n.className).split(' ').includes('wf-cond') && n.dataset.id === 'test-qa-pair')[0];
  P.find(qaCond, n => / on or off$/.test(n.attrs['aria-label']))[0].click();
  assert.doesNotMatch(wfTable.text, /behaviour-lens, integrity-lens/, 'toggling canvas condition updates live Step-by-step view');
  P.find(qaCond, n => / on or off$/.test(n.attrs['aria-label']))[0].click();

  P.button(P.ids.wf, 'quick').click();
  assert.match(wfTable.text, /Effective tier: Quick/);
  barChip('on the sensitive route').click();
  assert.match(wfTable.text, /Effective tier: Thorough \(sensitive route\)/);
  barChip('on the sensitive route').click();

  const canvasPb = P.find(P.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'Active playbook')[0];
  canvasPb.value = 'social-media-post';
  canvasPb.listeners.change.forEach(f => f({}));
  assert.match(wfTable.text, /social-media-post\.md/);
  assert.match(wfTable.text, /reader-lens/);
  P.button(wfTable, 'Table').click();
  assert.ok(P.find(wfTable, n => n.tag === 'table' && String(n.className).includes('wf-tbl')).length === 1);

  // ▶ Run it through sequentially highlights used skills (.wf-fired) before offered/conditional skills (.wf-fired-offer) in PACT-99 stage order.
  canvasPb.value = 'software-delivery';
  canvasPb.listeners.change.forEach(f => f({}));
  P.button(P.ids.wf, 'standard').click();
  const fired = [];
  for (const id of ['plan-grill-with-docs', 'plan-eagle-eye']) {
    const card = P.find(P.ids.wf, n => cardClasses(n).includes('wf-skill') && n.dataset.id === id)[0];
    const origAdd = card.classList.add;
    card.classList.add = function (cls) {
      if (cls === 'wf-fired' || cls === 'wf-fired-offer') fired.push({ id, cls });
      return origAdd.call(this, cls);
    };
  }
  P.button(P.ids.wf, '▶ Run it through').click();
  const firedOf = (id, cls) => fired.findIndex(x => x.id === id && x.cls === cls);
  await until(() => {
    t.mock.timers.tick(20);
    return firedOf('plan-grill-with-docs', 'wf-fired') >= 0 && firedOf('plan-eagle-eye', 'wf-fired-offer') >= 0;
  }, 'the run pulses both Plan skills');
  const iGrill = fired.findIndex(x => x.id === 'plan-grill-with-docs' && x.cls === 'wf-fired');
  const iEagle = fired.findIndex(x => x.id === 'plan-eagle-eye' && x.cls === 'wf-fired-offer');
  assert.ok(iGrill >= 0, 'active used skill pulses with .wf-fired');
  assert.ok(iEagle > iGrill, 'offered conditional skill pulses sequentially after earlier used skill with .wf-fired-offer');
  canvasPb.value = 'social-media-post';
  canvasPb.listeners.change.forEach(f => f({}));
});

// Backs PACT-323's done-criterion: a run the switch stopped ends without marking the page idle while a new run is going.
// A stopped run no longer frees the page, so Reset and a run's own end must each do it.
test('PACT-323: a stopped "Run it through" run leaves the new run going, so another click starts nothing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const P = bootPage();
  // The stub's classList keeps nothing, so each watched card writes down what the runs do to it.
  const watch = (kind, id) => {
    const card = P.find(P.ids.wf, n => cardClasses(n).includes(kind) && n.dataset.id === id)[0];
    const calls = [];
    card.classList.add = cls => calls.push(`add ${cls}`);
    card.classList.remove = cls => calls.push(`remove ${cls}`);
    return calls;
  };
  const tickUntil = (check, what, ms = 20) => until(() => {
    t.mock.timers.tick(ms);
    return check();
  }, what);
  const clickRun = () => P.button(P.ids.wf, '▶ Run it through').click();

  const oldStage = watch('wf-stage', 'plan');
  const firstSkill = watch('wf-skill', 'plan-grill-with-docs');
  clickRun();
  await tickUntil(() => firstSkill.includes('add wf-fired'), 'the first run is under way');
  assert.ok(!oldStage.includes('remove wf-active'), 'the first run is still on its first stage');

  const pbSelect = P.find(P.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'Active playbook')[0];
  pbSelect.value = 'social-media-post';
  pbSelect.listeners.change.forEach(f => f({}));
  const newStage = watch('wf-stage', 'brief-and-angle');
  const starts = (stage = newStage) => stage.filter(call => call === 'add wf-active').length;
  clickRun();
  assert.equal(starts(), 1, 'the new run starts at once');

  await tickUntil(() => oldStage.includes('remove wf-active'), 'the stopped run wakes from its pulse and ends');
  clickRun();
  assert.equal(starts(), 1, 'a click while the new run is going starts nothing');

  P.button(P.ids.reset, 'Reset').listeners['vl-reset'].forEach(f => f({}));
  const resetStage = watch('wf-stage', 'plan');
  const lastStage = watch('wf-stage', 'maintain');
  clickRun();
  assert.equal(starts(resetStage), 1, 'a run starts at once after Reset');
  await tickUntil(() => {
    clickRun();
    return starts(resetStage) === 2;
  }, 'a click starts a run again once the last one has ended', 500);
  assert.ok(lastStage.includes('remove wf-active'), 'the run went through its last stage before another could start');
});

// PACT-143 C4: Playbook switcher without false-dirty saves, skillStatus normalization, badges, legend, and table/accessibility polish.
test('PACT-143 C4: playbook switcher keeps untouched layout clean, skillStatus normalizes commands/plugins, and legend clears canvas nodes', async t => {
  const s = L.initialState();
  assert.equal(L.skillStatus('/pact:banish', s), 'installed');
  s.commands = [];
  assert.equal(L.skillStatus('/pact:banish', s), 'missing', '/pact:* commands resolve even when un-scanned');
  s.commands = null;
  assert.equal(L.skillStatus('test-driven-development', s), 'unscanned', 'un-scanned non-/pact:* skills return unscanned');
  const fakePact = { machine: null, yours: { skills: [{ name: 'test-driven-development' }, { name: 'eagle-eye' }], commands: [{ name: 'ship' }] } };
  assert.equal(L.skillStatus('test-driven-development', s, fakePact), 'installed');
  assert.equal(L.skillStatus('grimoire:eagle-eye', s, fakePact), 'installed', 'plugin:stem fallback matches local stem');
  assert.equal(L.skillStatus('/ship', s, fakePact), 'installed', 'leading slash stripped when checking PACT.yours.commands');
  assert.equal(L.skillStatus('never-installed', s, fakePact), 'missing');

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const P = bootPage();
  const unscannedCard = P.find(P.ids.wf, n => cardClasses(n).includes('wf-skill') && n.dataset.id === 'plan-eagle-eye')[0];
  assert.ok(!cardClasses(unscannedCard).includes('wf-skill--missing'), 'un-scanned card carries no amber missing border');
  assert.ok(P.find(unscannedCard, n => cardClasses(n).includes('wf-dot--unscanned')).length === 1, 'un-scanned canvas card renders .wf-dot--unscanned icon next to skill name');
  assert.doesNotMatch(unscannedCard.text, /Unscanned/, 'status detail moves out of canvas pill badge into Inspect');
  assert.match(unscannedCard.text, /2 · skill · offered/, 'PACT-99 skill order position shows on multi-skill stages');
  unscannedCard.listeners.keydown.forEach(f => f({ key: 'Enter', target: unscannedCard }));
  const inspectUnscanned = P.find(P.ids.wf, n => n.attrs.id === 'wf-tabpanel-inspect')[0];
  assert.match(inspectUnscanned.text, /Local status/);
  assert.match(inspectUnscanned.text, /Unscanned/);

  // #wf-table renders formatted <code> elements instead of literal raw backticks; stage nodes use non-heading .wf-stage-name; dismiss uses <button>.
  const wfTable = P.find(P.ids.wf, n => n.attrs.id === 'wf-table')[0];
  assert.doesNotMatch(wfTable.text, /`/, 'workflow table renders clean code tags without raw backticks');
  assert.ok(P.find(wfTable, n => n.tag === 'code' && n.text === 'grill-with-docs').length >= 1);
  const stageCards = P.find(P.ids.wf, n => cardClasses(n).includes('wf-stage'));
  assert.ok(stageCards.length >= 1 && stageCards.every(st => P.find(st, x => x.tag === 'h3').length === 0 && P.find(st, x => cardClasses(x).includes('wf-stage-name')).length === 1), 'stage cards use .wf-stage-name instead of skipped <h3> headings');
  assert.ok(P.find(P.ids.wf, n => n.tag === 'button' && cardClasses(n).includes('wf-x')).length >= 1, 'card dismiss controls are native buttons');

  // Start Run it through, switch playbook mid-flight, wait past first timer so runToken cancellation settles cleanly and a new run on Social Media Post starts cleanly.
  P.button(P.ids.wf, '▶ Run it through').click();
  const pbSelect = P.find(P.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'Active playbook')[0];
  pbSelect.value = 'social-media-post';
  pbSelect.listeners.change.forEach(f => f({}));
  assert.match(P.ids.wf.text, /Brief & Visual|Brief & Angle/);
  assert.match(P.ids.wf.text, /Social Media Post —/);
  assert.equal(P.find(P.ids.wf, n => cardClasses(n).includes('wf-stage') && n.dataset.id === 'plan').length, 0);
  const briefCard = P.find(P.ids.wf, n => cardClasses(n).includes('wf-stage') && n.dataset.id === 'brief-and-angle')[0];
  const briefSeen = [];
  const origBriefAdd = briefCard.classList.add;
  briefCard.classList.add = function (cls) { briefSeen.push(cls); return origBriefAdd.call(this, cls); };
  // The switch stops the run it finds; a run it did not stop would leave the page running, and this click would start nothing.
  P.button(P.ids.wf, '▶ Run it through').click();
  assert.ok(briefSeen.includes('wf-active'), 'switching playbook clears prior run state so new playbook runs cleanly');
  pbSelect.value = 'software-delivery';
  pbSelect.listeners.change.forEach(f => f({}));
  pbSelect.value = 'social-media-post';
  pbSelect.listeners.change.forEach(f => f({}));
  const undoBtn = P.find(P.ids.wf, n => n.tag === 'button' && n.attrs['aria-label'] === 'Undo')[0];
  assert.equal(undoBtn.disabled, true, 'viewing an untouched secondary playbook does not push undo history');
  const sLayout = L.startState();
  sLayout.parts.playbooks[1].graph.layout = { 'brief-and-angle': { x: 99, y: 99 } };
  assert.deepEqual(Object.keys(JSON.parse(L.builderWith(null, sLayout).text)), ['schema', 'base'], 'layout-only changes on secondary playbooks strip cleanly in playbooksExtra()');
  await send(P);
  assert.doesNotMatch(P.saved(), /workflow-social-media-post\.md/, 'untouched switch triggers no false-dirty playbook save');

  // Editing stage name on social-media-post updates the sent files and summary; Reset restores active playbook and Preview state.
  const stageCard = P.find(P.ids.wf, n => String(n.className).split(' ').includes('wf-stage') && n.dataset.id === 'brief-and-angle')[0];
  stageCard.listeners.keydown.forEach(f => f({ key: 'Enter', target: stageCard }));
  const inspectPane = P.find(P.ids.wf, n => n.attrs.id === 'wf-tabpanel-inspect')[0];
  const nameBox = P.find(inspectPane, n => n.tag === 'input' && n.attrs.type === 'text')[0];
  typeInto(nameBox, 'Brief & Hook');
  await send(P);
  assert.match(P.saved(), /blocks\/workflow-social-media-post\.md/);
  assert.match(P.saved(), /Brief & Hook/);
  assert.match(P.ids.summary.text, /1 playbook edited|Playbooks edited/i);
  P.button(wfTable, 'Step-by-step').click();
  P.button(P.ids.reset, 'Reset').listeners['vl-reset'].forEach(f => f({}));
  assert.equal(P.find(P.ids.wf, n => n.tag === 'select' && n.attrs['aria-label'] === 'Active playbook')[0].value, 'software-delivery', 'Reset returns canvas switcher to default playbook');
  assert.equal(P.button(wfTable, 'Table').attrs['aria-pressed'], 'true', 'Reset restores workflow view to Table');

  // Canvas legend clears canvas cards/nodes cleanly (sits inside .wf-centre below .wf-canvas) and lists all visual kinds including status dots.
  const legend = P.find(P.ids.wf, n => String(n.className).split(' ').includes('wf-legend'))[0];
  const canvasNode = P.find(P.ids.wf, n => String(n.className).split(' ').includes('wf-canvas'))[0];
  assert.ok(legend, 'wf-legend renders inside workflow workspace');
  assert.equal(P.find(canvasNode, n => String(n.className).split(' ').includes('wf-legend')).length, 0, 'wf-legend sits outside .wf-canvas so it never occludes nodes');
  assert.ok(!String(legend.className).split(' ').includes('wf-node'), 'wf-legend never carries .wf-node');
  assert.match(legend.text, /Stage/);
  assert.match(legend.text, /Skill/);
  assert.match(legend.text, /Installed/);
  assert.match(legend.text, /Missing/);
  assert.match(legend.text, /Unscanned/);
  assert.match(legend.text, /Lens offer/);
  assert.match(legend.text, /Back-edge/);
  assert.ok(P.find(legend, n => cardClasses(n).includes('wf-dot--installed')).length === 1);
  assert.ok(P.find(legend, n => cardClasses(n).includes('wf-dot--missing')).length === 1);
  assert.ok(P.find(legend, n => cardClasses(n).includes('wf-dot--unscanned')).length === 1);

  // Scanned canvas .wf-skill cards render status dots beside names + full details inside Inspect, without amber skill headings or left-gutter routing.
  const scannedDoc = { schema: 1, title: 'Canvas dots', yours: { skills: [{ name: 'grill-with-docs', description: 'Grill' }], commands: [] } };
  const P2 = bootPage({ page: buildPage(REPO, PAGE, builderFile(t, scannedDoc)) });
  const skillCard = id => P2.find(P2.ids.wf, n => cardClasses(n).includes('wf-skill') && n.dataset.id === id)[0];
  assert.ok(!cardClasses(skillCard('plan-grill-with-docs')).includes('wf-skill--missing'));
  assert.ok(P2.find(skillCard('plan-grill-with-docs'), n => cardClasses(n).includes('wf-dot--installed')).length === 1);
  assert.match(skillCard('plan-grill-with-docs').text, /1 · skill · used/);
  assert.ok(cardClasses(skillCard('plan-eagle-eye')).includes('wf-skill--missing'));
  assert.ok(P2.find(skillCard('plan-eagle-eye'), n => cardClasses(n).includes('wf-dot--missing')).length === 1);
  assert.doesNotMatch(skillCard('plan-eagle-eye').text, /Missing/, 'status details stay in Inspect instead of pill text on card');
  skillCard('plan-eagle-eye').listeners.keydown.forEach(f => f({ key: 'Enter', target: skillCard('plan-eagle-eye') }));
  assert.match(P2.find(P2.ids.wf, n => n.attrs.id === 'wf-tabpanel-inspect')[0].text, /Local statusMissing|Missing.*Install locally/);
  assert.ok(PAGE.includes('.wf-skill.wf-fired-offer'));
  assert.ok(PAGE.includes('@keyframes wf-fire-offer'));
  assert.ok(MODULE.includes("if (e.kind === 'check' || e.kind === 'use') return curve(portPos(e.from, 'down'), portPos(e.to, 'top'));"), 'check/use links use direct vertical curves');

  // CSS precedence: .wf-skill--missing before .wf-skill.wf-pass and .wf-skill.wf-bad.wf-skill--missing; .wf-skill .wf-q b uses neutral ink.
  const idxMissing = PAGE.indexOf('.wf-skill.wf-skill--missing');
  const idxPass = PAGE.indexOf('.wf-skill.wf-pass');
  const idxBad = PAGE.indexOf('.wf-skill.wf-bad, .wf-skill.wf-bad.wf-pass, .wf-skill.wf-bad.wf-skill--missing');
  assert.ok(idxMissing > 0 && idxMissing < idxPass && idxPass < idxBad, 'skill badge border precedence holds');
  assert.match(PAGE, /\.wf-skill \.wf-q b \{ color: var\(--vl-ink-70\); \}/);
});
