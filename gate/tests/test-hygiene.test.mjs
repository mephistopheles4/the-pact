// PACT-319: the gate's tests wait for the event, not for a time, and check what the code does, not how its source is
// worded (Writing a gate test, "Wait for the event, not for a time"). This guard reads the code of every test file and
// helper in this folder and refuses a timer, a stopwatch, a limit on elapsed time, a short timeout on a process or a
// test, a copy of the shared wait, and a read of shipped code as text matched against a pattern. The count is held at
// zero: no comment lifts a rule, and nothing is excepted but the shared wait module, the one file that names a timer.
//
// What it reads: a file's code, with its comments, strings, template text and regular expressions blanked out first, so
// a program a test writes for a child process, and a hook's settings written as data, are not read. That is a blind
// spot by choice: such text is the code under test, not the test waiting. Other blind spots of a text scan: a name put
// together at run time, a timer in a file outside this folder, a short time handed to the product as a setting, and a
// count of event-loop turns standing in for a wait. A reviewer reads for those by hand.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const HERE = import.meta.dirname;
const SHARED_WAIT = 'wait.mjs';
// The one file allowed to read shipped code as text: each test in it a pin with its reason, approved by the owner.
const SOURCE_PINS = 'source-pins.test.mjs';
const LONGEST_SHORT_MS = 60_000;

/** The code of a source text: comments, strings, template text and regular expressions blanked, line breaks kept. */
export function codeOf(src) {
  let out = '';
  let i = 0;
  const braces = []; // for each open `${`, the brace depth inside it
  let depth = 0;
  let last = ''; // the last character of code that is not white space, to tell a regular expression from a division
  let word = ''; // the last word of code, for `return /x/`
  const blank = s => s.replace(/[^\n]/g, ' ');
  const take = end => {
    out += blank(src.slice(i, end));
    i = end;
  };
  const template = () => {
    // From just after a backtick or a closing `}` of `${`, to the next `${` or the closing backtick.
    let j = i;
    for (; j < src.length; j++) {
      if (src[j] === '\\') j++;
      else if (src[j] === '`') {
        take(j);
        out += '`';
        i = j + 1;
        last = '`';
        return;
      } else if (src[j] === '$' && src[j + 1] === '{') {
        take(j);
        out += '${';
        i = j + 2;
        braces.push(depth);
        depth += 1;
        last = '{';
        return;
      }
    }
    take(src.length);
  };
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      const end = src.indexOf('\n', i);
      take(end < 0 ? src.length : end);
    } else if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      take(end < 0 ? src.length : end + 2);
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out += c;
      i += 1;
      take(Math.min(j, src.length));
      if (i < src.length) out += src[i++];
      last = c;
    } else if (c === '`') {
      out += '`';
      i += 1;
      template();
    } else if (c === '/' && (/[(,=:[!&|?{};+\-*%<>~^]/.test(last) || last === '' || /^(return|typeof|case|in|of|void|delete|throw|new)$/.test(word))) {
      let j = i + 1;
      let inClass = false;
      for (; j < src.length && src[j] !== '\n'; j++) {
        if (src[j] === '\\') j++;
        else if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
      }
      out += '/';
      i += 1;
      take(j);
      if (i < src.length && src[i] === '/') out += src[i++];
      while (i < src.length && /[a-z]/.test(src[i])) out += src[i++];
      last = '/';
      word = '';
    } else {
      if (c === '{') depth += 1;
      if (c === '}') {
        depth -= 1;
        if (braces.length && depth === braces[braces.length - 1]) {
          braces.pop();
          out += '}';
          i += 1;
          template();
          continue;
        }
      }
      out += c;
      i += 1;
      if (!/\s/.test(c)) {
        last = c;
        word = /[\w$]/.test(c) ? (/[\w$]/.test(src[i - 2] ?? '') ? word + c : c) : '';
      }
    }
  }
  return out;
}

const NEXT = {
  timer: 'NEXT: wait for what you check with until from the shared wait module; for the product\'s own times, a mocked clock (t.mock.timers with setTimeout and Date), set before the code takes its timers.',
  stopwatch: 'NEXT: count the work (entries read, calls, parses) instead of timing it, or wait for the event with until.',
  limit: 'NEXT: assert order, a cause, or a count of work, not a duration; a hang is ended by until\'s one deadline.',
  timeout: `NEXT: drop the timeout, or give one of at least ${LONGEST_SHORT_MS / 1000} s that only ends a hang; to test a product limit, hand the product its own shorter setting and wait for its refusal.`,
  copy: 'NEXT: import until from the shared wait module instead of writing a copy.',
  source: `NEXT: run the code and check what it does; a copy that must agree with its source, or a property no run can show, goes in ${SOURCE_PINS} as a pin with its reason, for the owner to approve.`,
  pin: 'NEXT: put a line starting // Pin: just above the test, saying why no run can check it, so the owner can approve it.',
};

const CALLS_WITH_TIMEOUT = /(?:^|[^\w$.])(?:spawnSync|execFileSync|execSync|spawn|execFile|exec|fork|test|it|describe)\s*$/;

/** The line number of an offset. */
const lineOf = (text, at) => text.slice(0, at).split('\n').length;

/** The open bracket that holds an offset of the code, as its offset, or -1. */
function opener(code, at) {
  let depth = 0;
  for (let j = at - 1; j >= 0; j--) {
    const c = code[j];
    if (c === ')' || c === ']' || c === '}') depth += 1;
    else if (c === '(' || c === '[' || c === '{') {
      if (depth === 0) return j;
      depth -= 1;
    }
  }
  return -1;
}

/** The text before the call whose options object holds an offset of the code, or '' when the object is no call's argument. */
function enclosingCall(code, at) {
  const brace = opener(code, at);
  if (brace < 0 || code[brace] !== '{') return '';
  const before = code.slice(0, brace).trimEnd();
  if (!/[(,]$/.test(before)) return '';
  const paren = opener(code, brace);
  return paren >= 0 && code[paren] === '(' ? code.slice(Math.max(0, paren - 40), paren) : '';
}

/** Each finding in one file's source: { line, rule, what }. */
export function findings(name, src) {
  const code = codeOf(src);
  const out = [];
  const hit = (re, rule, what) => {
    for (const m of code.matchAll(re)) out.push({ line: lineOf(code, m.index), rule, what: what(m) });
  };
  if (name !== SHARED_WAIT) {
    hit(/\b(setTimeout|setInterval|setImmediate|Atomics\s*\.\s*wait(?:Async)?|scheduler\s*\.\s*wait|AbortSignal\s*\.\s*timeout)\b/g, 'timer', m => m[1]);
    // The code keeps each string's place, so a module name is read from the source at the place the code shows an import.
    for (const m of code.matchAll(/\bfrom\s+(?=['"])|\b(?:require|import)\(\s*(?=['"])/g)) {
      const at = m.index + m[0].length;
      if (/^['"](?:node:)?timers(?:\/promises)?['"]/.test(src.slice(at))) out.push({ line: lineOf(code, m.index), rule: 'timer', what: 'the timers module' });
    }
    hit(/\b(performance\s*\.\s*now|hrtime|console\s*\.\s*time(?:End|Log)?)\b/g, 'stopwatch', m => m[1].replace(/\s/g, ''));
    hit(/\bDate\s*\.\s*now\b(?!\s*\()/g, 'stopwatch', () => 'Date.now handed on uncalled');
    hit(/\bDate\s*\.\s*now\s*\(\s*\)\s*(?:[<>]=?|-\s*[A-Za-z_$])|(?<![=>])[<>]=?\s*Date\s*\.\s*now\s*\(\s*\)/g, 'limit', () => 'a clock read compared or taken from another');
    hit(/\b(?:function\s+|(?:const|let|var)\s+)(until|untilEnded|comes)\b/g, 'copy', m => m[1]);
  }
  for (const m of code.matchAll(/\btimeout\s*:\s*([\d_]+)\b/g)) {
    const ms = Number(m[1].replace(/_/g, ''));
    if (ms < LONGEST_SHORT_MS && CALLS_WITH_TIMEOUT.test(enclosingCall(code, m.index))) out.push({ line: lineOf(code, m.index), rule: 'timeout', what: `timeout: ${m[1]}` });
  }
  // A read of shipped JavaScript, kept in a name and then matched, or matched where it is read; the pins file alone may.
  // A path kept in a name first (const CLEF_PATH = join(REPO, ...)) is read as the expression it holds.
  const paths = new Map();
  for (const m of code.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*([^;\n]*)/g)) paths.set(m[1], src.slice(m.index, m.index + m[0].length));
  for (const m of code.matchAll(/(?:(?:const|let|var)\s+([\w$]+)\s*=\s*)?readFileSync\(([^;\n]*?)\)/g)) {
    const [, held] = m;
    const raw = src.slice(m.index, m.index + m[0].length);
    const first = /readFileSync\(\s*([\w$]+)\s*[,)]/.exec(raw)?.[1];
    const args = first && paths.has(first) ? `${raw} ${paths.get(first)}` : raw;
    // Shipped code is the repository's own: a read rooted at REPO or at this file's URL, not at a test's copy of it.
    if (!/['"`][^'"`]*\.m?js['"`]/.test(args) || !/\b(?:pact|gate|bin|builder|GATE)\b/.test(args) || /\btests\b/.test(args) || !/\b(?:REPO|GATE)\b|import\.meta|new URL\(/.test(args)) continue;
    const rest = code.slice(m.index);
    const matched = held
      ? new RegExp(`\\b${held}\\s*\\.\\s*(?:match|matchAll|includes|indexOf|search|startsWith|endsWith|split)\\s*\\(|\\.(?:test|exec)\\(\\s*${held}\\b|assert\\s*\\.\\s*(?:match|doesNotMatch)\\(\\s*${held}\\b`).test(rest)
      : /^[^;\n]*\)\s*\.\s*(?:match|matchAll|includes|indexOf|search|split)\s*\(/.test(rest) || /\.\s*(?:exec|test)\s*\(\s*$/.test(code.slice(Math.max(0, m.index - 40), m.index));
    if (matched && name !== SOURCE_PINS) out.push({ line: lineOf(src, m.index), rule: 'source', what: `shipped code read as text${held ? ` into ${held}` : ''}` });
  }
  // Each pin says why it is one, on the line just above it.
  if (name === SOURCE_PINS) {
    const lines = src.split('\n');
    for (const m of code.matchAll(/^test\(/gm)) {
      const n = lineOf(code, m.index);
      if (!/^\/\/ Pin: \S/.test(lines[n - 2] ?? '')) out.push({ line: n, rule: 'pin', what: 'a pin with no reason' });
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

/** The refusal lines for a set of findings, each with its next step. */
export const refusals = (file, list) => list.flatMap(f => [`REFUSED test-hygiene/${f.rule} ${file}:${f.line} ${f.what}`, NEXT[f.rule]]);

// Writing a gate test, "Wait for the event, not for a time": the folder's code holds no finding.
test('test hygiene: no test or helper here names a timer, times a step, races a deadline, or reads shipped code as text', () => {
  const files = readdirSync(HERE).filter(n => n.endsWith('.mjs'));
  assert.ok(files.length > 50, 'the folder was read');
  const lines = files.flatMap(n => refusals(n, findings(n, readFileSync(join(HERE, n), 'utf8'))));
  assert.deepEqual(lines, []);
});

// One planted case per rule, each refused with its next step, and the shared wait module alone left to name a timer.
test('test hygiene: each rule refuses its planted case, names the line, and gives the next step', () => {
  const plants = [
    ['timer', 'await new Promise(r => setTimeout(r, 50));'],
    ['timer', "import * as timers from 'node:timers/promises';"],
    ['timer', 'Atomics.wait(cell, 0, 0, 20);'],
    ['stopwatch', 'const started = performance.now();'],
    ['stopwatch', 'const t0 = process.hrtime.bigint();'],
    ['stopwatch', 'const clock = { now: Date.now };'],
    ['limit', 'assert.ok(Date.now() - started < 2000);'],
    ['timeout', "const r = spawnSync('git', ['status'], { timeout: 5000 });"],
    ['timeout', "test('x', { timeout: 2_000 }, () => {});"],
    ['copy', 'async function until(check) { for (;;) if (await check()) return; }'],
    ['source', "const src = readFileSync(join(REPO, 'pact', 'tools', 'cleaner.mjs'), 'utf8');\nassert.match(src, /walk/);"],
    ['source', "const P = join(REPO, 'pact', 'tools', 'clef.mjs'); const text = readFileSync(P, 'utf8'); assert.equal(text.split('x').length, 2);"],
  ];
  for (const [rule, text] of plants) {
    const src = `const a = 1;\n${text}\n`;
    const found = findings('planted.test.mjs', src);
    assert.deepEqual(found.map(f => [f.rule, f.line]), [[rule, 2]], text);
    const [refused, next] = refusals('planted.test.mjs', found);
    assert.match(refused, new RegExp(`^REFUSED test-hygiene/${rule} planted\\.test\\.mjs:2 `));
    assert.match(next, /^NEXT: /);
  }
  assert.deepEqual(findings(SHARED_WAIT, 'await new Promise(r => setTimeout(r, 10));'), [], 'the shared wait module names its timer');
  // The pins file: a pin with its reason passes, and one with none is refused.
  const read = "const src = readFileSync(join(REPO, 'pact', 'tools', 'clef.mjs'), 'utf8');\n";
  assert.deepEqual(findings(SOURCE_PINS, `${read}// Pin: no run can see it.\ntest('p', () => assert.match(src, /x/));\n`), []);
  const bare = findings(SOURCE_PINS, `${read}\ntest('p', () => assert.match(src, /x/));\n`);
  assert.deepEqual(bare.map(f => [f.rule, f.line]), [['pin', 3]]);
  assert.match(refusals(SOURCE_PINS, bare)[1], /^NEXT: /);
});

// The blind spot by choice: text a test writes for a child process, and settings written as data, are not the test waiting.
test('test hygiene: program text in strings, hook timeouts in data, and a mocked clock are not findings', () => {
  const clean = [
    "edit(root, 'gate/install-run.mjs', 'async function main() {', 'async function main() {\\n  setInterval(() => {}, 1000);');",
    'const child = `setTimeout(() => process.exit(1), ${ms});`;',
    "const hook = { type: 'command', command: 'echo mine', timeout: 5 };",
    "t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });",
    "const old = new Date(Date.now() - 60_000);",
    '// performance.now() in a comment',
    'const re = /setTimeout\\(/;',
    "const r = spawnSync('git', ['status'], { timeout: 60_000 });",
  ];
  for (const text of clean) assert.deepEqual(findings('clean.test.mjs', `${text}\n`), [], text);
});
