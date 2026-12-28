// Test helpers that touch nothing (#151): the gate's paths, built from this
// file's own location, and text built or read in memory. Importing this file,
// or calling anything in it, reads no file and starts no process.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const GATE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = resolve(GATE, '..');
export const SEAM_A = join(GATE, 'seam-a.mts');
export const RENDER = join(GATE, 'render.mts');

// The open marks the pact source carries (#53), written out here rather than
// read from gates/render.mts, so the tests' expected render is their own.
export const OPEN_MARKS = Object.freeze(['config-notice', 'usage-pause', 'usage-pause-session', 'tool-poster', 'tool-cleaner', 'tool-agent-identity', 'tool-signet', 'tool-athanor', 'moves', 'tiers', 'workflow', 'lenses', 'qualities', 'cost-limits']);
const OPEN_MARK_LINE_RE = new RegExp(`^ *<!-- pact:(?:begin|end) (?:${OPEN_MARKS.join('|')}) -->$`);

/**
 * The limit the gate holds the rendered rules under (PACT-358): the lowest
 * `rules.cap` or `rules.sharedCap` of any harness in `known`, the parsed
 * `harnesses/known.json`. It throws when no harness sets one.
 */
export function lowestRulesCap(known) {
  const caps = known.flatMap(h => [h.rules?.cap, h.rules?.sharedCap]).filter(Number.isInteger);
  if (!caps.length) throw new Error('no known harness sets a rules cap');
  return Math.min(...caps);
}

/** Whether `text`, in UTF-8 bytes, is under `limit`: the check the gate holds the rendered rules to (PACT-358). */
export function underRulesCap(text, limit) {
  return Buffer.byteLength(text, 'utf8') < limit;
}

/** The no-configuration render, computed independently: `text` with its open-mark lines removed. */
export function withoutOpenMarks(text) {
  return text
    .split('\n')
    .filter(l => !OPEN_MARK_LINE_RE.test(l))
    .join('\n');
}

/**
 * A rules or agent file as Claude Code receives it, worked
 * out apart from the renderer: the models line, with its sentence on a cell
 * that gives `claude` its own effort, no capability mark, no part for
 * a harness without subagents or one that can't hold an agent to its tools, and
 * each role as Claude Code's own model.
 */
export function forClaude(text) {
  const own = /^\|.*\(claude: /m.test(text) ? " Where a table cell names `claude`, take the effort given there instead of the cell's first." : '';
  return text
    .replace(/<!-- pact:unless (?:subagents|tool-limits|settings-env) -->\n[\s\S]*?<!-- pact:end -->\n/g, '')
    .replace(/^<!-- pact:(?:if [a-z-]+|end) -->\n/gm, '')
    .replace('<!-- pact:models -->\n', `\nHere the planning model is \`opus\`, the executor model \`opus\` and the light model \`haiku\`.${own}\n`)
    .replace(/^model: planning$/m, 'model: opus')
    .replace(/^model: light$/m, 'model: haiku');
}

/** An agent file from frontmatter lines and a body. */
export function agent(lines, body = 'Body.\n') {
  return `---\n${lines.join('\n')}\n---\n\n${body}`;
}

export const READ_ONLY = 'tools: [Read, Glob, Grep]';

/** A minimal valid unmigrated agent named `name`. */
export function plainAgent(name, extra = [], tools = READ_ONLY) {
  return agent([`name: ${name}`, 'description: A test agent.', ...(tools === null ? [] : [tools]), ...extra]);
}

/** The FAIL rule names in seam A's output. */
export function failRules(stdout) {
  return stdout
    .split('\n')
    .filter(l => l.startsWith('FAIL '))
    .map(l => l.slice(5).split(':')[0]);
}

export function lastLine(stdout) {
  const ls = stdout.split('\n').filter(l => l !== '');
  return ls[ls.length - 1];
}

// ------------------------------------------------------------ bad cases as rows (#140, plain loops since #272)

/** One bad case: what it plants on the base input, the rule ids it must fail with, and why it is there. */
export type Row = { id: string; plant: (base?: any, t?: any) => any; fails: string[]; says?: RegExp; why: string };

/** A gate module's result from its exit code and output: the FAIL rule ids, the last line, and all of it for `says`. */
export function moduleResult(code, stdout, stderr = '') {
  return { code, fails: failRules(stdout), last: lastLine(stdout), out: stdout + stderr };
}

/** A base input's result passes: exit 0, `RESULT: pass` last, and no FAIL line. */
export function assertPasses(r) {
  assert.equal(r.code, 0, r.out);
  assert.equal(r.last, 'RESULT: pass', r.out);
  assert.deepEqual(r.fails, [], r.out);
}

const sortedSet = a => [...new Set(a)].sort();

/**
 * A row's result fails as it should: exit 1, `RESULT: fail` last, the set of
 * FAIL rule ids equal to `ids` (equal, not includes), and the output matching
 * `says` when it is given.
 */
export function assertFails(r, ids, says?) {
  assert.equal(r.code, 1, r.out);
  assert.equal(r.last, 'RESULT: fail', r.out);
  assert.deepEqual(sortedSet(r.fails), sortedSet(ids), r.out);
  if (says) assert.match(r.out, says, r.out);
}

// ------------------------------------------------------------ a module's source as tokens

const PUNCT_REGEX_AFTER = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const WORDS_REGEX_AFTER = new Set(['return', 'typeof', 'case', 'of', 'in', 'void', 'delete', 'throw', 'yield', 'await']);

/** A module's source as tokens: { t: 'str', v } for a string literal (a template only when it has no ${}), { t: 'tpl' } for one that has, { t: 're' } for a regex literal, { t: 'word', v }, { t: 'p', v }. Comments are dropped. */
export function tokens(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  const prev = () => out[out.length - 1];
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      const j = src.indexOf('\n', i);
      i = j < 0 ? n : j;
    } else if (c === '/' && src[i + 1] === '*') {
      const j = src.indexOf('*/', i + 2);
      i = j < 0 ? n : j + 2;
    } else if (c === '"' || c === "'") {
      let s = '';
      i += 1;
      while (i < n && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') {
          s += src[i + 1] ?? '';
          i += 2;
        } else s += src[i++];
      }
      i += 1;
      out.push({ t: 'str', v: s });
    } else if (c === '`') {
      let s = '';
      let plain = true;
      i += 1;
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') {
          s += src[i + 1] ?? '';
          i += 2;
        } else if (src[i] === '$' && src[i + 1] === '{') {
          plain = false;
          let depth = 1;
          i += 2;
          while (i < n && depth > 0) {
            const d = src[i];
            if (d === '"' || d === "'" || d === '`') {
              i += 1;
              while (i < n && src[i] !== d) i += src[i] === '\\' ? 2 : 1;
            } else if (d === '{') depth += 1;
            else if (d === '}') depth -= 1;
            i += 1;
          }
        } else s += src[i++];
      }
      i += 1;
      out.push(plain ? { t: 'str', v: s } : { t: 'tpl' });
    } else if (c === '/' && (!prev() || (prev().t === 'p' && PUNCT_REGEX_AFTER.has(prev().v)) || (prev().t === 'word' && WORDS_REGEX_AFTER.has(prev().v)))) {
      // A regex literal: skipped, and kept as one token that is no bracket.
      i += 1;
      let inClass = false;
      while (i < n && src[i] !== '\n') {
        if (src[i] === '\\') i += 2;
        else if (src[i] === '[') (inClass = true), (i += 1);
        else if (src[i] === ']') (inClass = false), (i += 1);
        else if (src[i] === '/' && !inClass) break;
        else i += 1;
      }
      i += 1;
      while (i < n && /[a-z]/.test(src[i])) i += 1;
      out.push({ t: 're' });
    } else if (/\s/.test(c)) i += 1;
    else if (/[A-Za-z0-9_$]/.test(c)) {
      let w = '';
      while (i < n && /[A-Za-z0-9_$]/.test(src[i])) w += src[i++];
      out.push({ t: 'word', v: w });
    } else {
      out.push({ t: 'p', v: c });
      i += 1;
    }
  }
  return out;
}

// ------------------------------------------------------------ edits to open parts (#94), built independently of the renderer

/** `src` with the lines between `mark`'s two mark lines replaced by fn(lines, indent). */
export function editPart(src, mark, fn) {
  const re = new RegExp(`^( *)<!-- pact:begin ${mark} -->\\n((?:.*\\n)*?)\\1<!-- pact:end ${mark} -->\\n`, 'm');
  const m = re.exec(src);
  assert.ok(m, `no ${mark} part in the source`);
  const [, indent, body] = m;
  const now = body === '' ? [] : body.slice(0, -1).split('\n');
  const next = fn(now, indent);
  const part = `${indent}<!-- pact:begin ${mark} -->\n${next.map(l => `${l}\n`).join('')}${indent}<!-- pact:end ${mark} -->\n`;
  return src.slice(0, m.index) + part + src.slice(m.index + m[0].length);
}

/** Apply a unified diff to `text`, checking each hunk's counts and context. Throws on any mismatch. */
export function applyDiff(text, diff) {
  const src = text.split('\n');
  const lines = diff.split('\n');
  assert.equal(lines[lines.length - 1], '', 'the diff ends with a line feed');
  const out = [];
  let at = 0;
  let i = 0;
  if (!lines[0]?.startsWith('--- default/workflow: ')) {
    assert.equal(lines[0], '--- default/CLAUDE.md');
    assert.equal(lines[1], '+++ configured/CLAUDE.md');
    i = 2;
    while (i < lines.length - 1 && !lines[i].startsWith('--- default/workflow: ')) {
      const h = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(lines[i]);
      assert.ok(h, `not a hunk header: ${lines[i]}`);
      const [oldStart, oldLen, , newLen] = h.slice(1).map(Number);
      const from = oldLen ? oldStart - 1 : oldStart;
      assert.ok(from >= at, 'hunks out of order');
      out.push(...src.slice(at, from));
      at = from;
      let o = 0;
      let n = 0;
      for (i += 1; i < lines.length - 1 && !lines[i].startsWith('@@') && !lines[i].startsWith('--- default/workflow: '); i += 1) {
        const [sign, rest] = [lines[i][0], lines[i].slice(1)];
        if (sign === ' ' || sign === '-') {
          assert.equal(src[at], rest, `context or removed line ${at + 1} does not match`);
          at += 1;
          o += 1;
        }
        if (sign === ' ' || sign === '+') {
          out.push(rest);
          n += 1;
        }
        assert.ok(' -+'.includes(sign), `a diff line with no sign: ${lines[i]}`);
      }
      assert.deepEqual([o, n], [oldLen, newLen], 'a hunk count does not match its lines');
    }
  }
  out.push(...src.slice(at));
  while (i < lines.length - 1) {
    const hdr = /^--- default\/workflow: ([a-z0-9][a-z0-9-]{0,63}) \(blocks\/([a-z0-9][a-z0-9-]{0,63}\.md)\)$/.exec(lines[i]);
    assert.ok(hdr, `bad workflow diff header: ${lines[i]}`);
    assert.equal(lines[i + 1], `+++ configured/workflow: ${hdr[1]}`, `bad configured workflow header: ${lines[i + 1]}`);
    const wh = /^@@ -0,0 \+1,(\d+) @@$/.exec(lines[i + 2]);
    assert.ok(wh, `bad workflow hunk header: ${lines[i + 2]}`);
    const count = Number(wh[1]);
    i += 3;
    for (let k = 0; k < count; k++, i++) {
      assert.ok(i < lines.length - 1 && lines[i].startsWith('+'), `bad workflow diff line: ${lines[i]}`);
    }
  }
  return out.join('\n');
}

/**
 * Skip a test whose environment is wrong, except on Linux under CI (#311): the
 * gate job is where the Linux-only cases run, and a skip counts as a pass, so
 * there the wrong environment fails the test instead.
 */
export function skipUnlessLinuxCi(t, reason, { platform = process.platform, ci = process.env.CI } = {}) {
  if (platform === 'linux' && ci) assert.fail(`Linux CI must run this case, but: ${reason}`);
  t.skip(reason);
}

/**
 * A rules text as a Claude Code install writes it (PACT-382): the rules file
 * above the work line, the work file below it, and the hash --apply binds.
 */
export function claudeCut(text) {
  const [head, work, ...more] = text.split('<!-- pact:work -->\n');
  if (work === undefined || more.length) throw new Error('the text does not hold one work line');
  const sha = b => createHash('sha256').update(b).digest('hex');
  const rules = Buffer.from(`${head.replace(/\n+$/, '')}\n`);
  return { rules, work: Buffer.from(work), hash: sha(`claude ${sha(rules)}\nwork ${sha(work)}\n`) };
}

// Wording that says who a checkpoint waits for, or that none does: only the rules file says that.
const SHARED = String.raw`I decide|I answer|I say yes|I pick|I take it or not|comes to me|never waits?|checkpoints? (?:never |no longer |do(?:es)?(?: not|n\\?['’]t) )?waits?|waits (?:for|on) (?:me|my)|waits as|waits above|no stop of (?:its|their) own`;
// In a session's text "you" is the session, and in a public one it is the owner. A script's "stop and tell the owner" is a stop the rules have.
const SESSION_WAITS = new RegExp(String.raw`\b(?:${SHARED}|stop and ask|stop and tell|is mine)\b`, 'i');
export const PUBLIC_WAITS = new RegExp(String.raw`\b(?:${SHARED}|you decide|you answer|you say yes|comes to you|waits (?:for|on) your?|do(?:es)?(?: not|n\\?['’]t) wait for you|you take it or not|when (?:I|you) choose it|decides at every seam)\b`, 'i');
export const WAIT_RULE = '"Checkpoints" and "What waits" in pact/rules.md';

/** Each file but the rules file that words a checkpoint as a wait. */
export function waitProblems(texts, waits = SESSION_WAITS) {
  return [...texts].flatMap(([name, text]) => {
    const found = name === 'rules.md' ? null : waits.exec(text.replace(/\s+/g, ' '));
    return found ? [`${name} says "${found[0]}": match ${WAIT_RULE}, or cut it`] : [];
  });
}
