// The pact's shared guard. A harness's
// PreToolUse hook runs a thin wrapper beside this file before the calls it
// matches; the wrapper hands the call here, and this answers it against
// rules.json and, while agent-identity is on, the identity checks, which read
// what the install wrote: the environment, the agent gitconfig, gh-app-auth's
// config and the record of their sha256 values. It reads them as data: it
// spawns nothing, writes nothing, sends nothing. Codex's config.toml it reads
// through the TOML parser in the pact's packages, loaded for a Codex call's
// state check and never for another harness's call.
//
// Every failure is thrown as a GuardFailure with a code from the wrappers'
// closed list, so a wrapper can answer deny with fixed text. Nothing from the
// call, from those files, or from any error's own text is ever part of an
// answer's reason or failure message.

import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envGlob } from './env-glob.mjs';
import { GH_FORM, GIT_NETWORK, INCLUDE_FORM, POSTER_SCRIPT, TAUGHT, gitForm, isGhForm } from './github-commands.mjs';

/** The longest command the guard reads; a longer one is refused, so a huge command can't outrun the hook's timeout. */
export const COMMAND_MAX = 1024 * 1024;
const GITCONFIG_MAX = 1024 * 1024;

export class GuardFailure extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const fail = code => {
  throw new GuardFailure(code);
};

const PROVIDERS = Object.freeze(['claude', 'codex', 'antigravity']);
const SHELLS = Object.freeze(['bash', 'powershell', 'unknown']);

// ------------------------------------------------------------ closed command & option tables

const GIT_GLOBAL_VALUE_OPTS = Object.freeze(new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix', '--exec-path', '--list-cmds', '--attr-source']));
const CONTROL_KEYWORDS = Object.freeze(new Set(['if', 'then', 'elif', 'else', 'fi', 'for', 'while', 'until', 'select', 'do', 'done', 'case', 'esac', 'function', 'coproc']));
const CONTROL_OPENERS = Object.freeze(new Set(['then', 'elif', 'else', 'do']));
/** The shell words a command follows in the same segment. After `for`, `case`, `select` or `function` comes a name, so those stay out. */
const COMMAND_OPENERS = Object.freeze(new Set([...CONTROL_OPENERS, 'if', 'while', 'until', 'coproc', '!']));
const PS_ENV_ITEM_CMDS = Object.freeze(new Set([
  'remove-item', 'set-item', 'clear-item', 'new-item', 'rename-item', 'move-item', 'copy-item',
  'del', 'rm', 'ri', 'si', 'cli', 'ni', 'erase', 'ren', 'rni', 'mv', 'mi', 'move', 'cpi', 'cp', 'copy',
]));
const PS_BLOCK_PREFIXES = Object.freeze(new Set([
  'try', 'catch', 'finally', 'else', 'do', 'begin', 'process', 'end', '%', '?',
  'foreach', 'foreach-object', 'where', 'where-object', 'trap', 'filter',
  'data', 'icm', 'invoke-command', 'measure-command',
]));

// ------------------------------------------------------------ tokenizer

function buildLineIndex(command) {
  const rawLast = new Map();
  const strippedLast = new Map();
  let pos = 0;
  const n = command.length;
  while (pos < n) {
    const nl = command.indexOf('\n', pos);
    const end = nl === -1 ? n : nl;
    const line = command.slice(pos, end).replace(/\r$/, '');
    rawLast.set(line, pos);
    strippedLast.set(line.replace(/^\t+/, ''), pos);
    if (nl === -1) break;
    pos = nl + 1;
  }
  return { rawLast, strippedLast };
}

function findClosingBacktick(command, openIdx) {
  let k = openIdx + 1;
  const n = command.length;
  while (k < n) {
    const ch = command[k];
    if (ch === '\\' && k + 1 < n) {
      k += 2;
    } else if (ch === '`') {
      return k;
    } else if (ch === '$' && command[k + 1] === "'") {
      k += 2;
      while (k < n) {
        if (command[k] === '\\' && k + 1 < n) k += 2;
        else if (command[k++] === "'") break;
      }
    } else if (ch === "'") {
      k++;
      while (k < n && command[k++] !== "'");
    } else if (ch === '"') {
      k++;
      while (k < n) {
        if (command[k] === '\\' && k + 1 < n) k += 2;
        else if (command[k++] === '"') break;
      }
    } else {
      k++;
    }
  }
  return -1;
}

function unescapeBacktickBody(body, inDoubleQuote) {
  let out = '';
  for (let k = 0; k < body.length; k++) {
    if (body[k] === '\\' && k + 1 < body.length) {
      const nxt = body[k + 1];
      if (nxt === '$' || nxt === '`' || nxt === '\\' || (inDoubleQuote && nxt === '"')) {
        out += nxt;
        k++;
        continue;
      }
    }
    out += body[k];
  }
  return out;
}

/**
 * The commands an expanding bash heredoc body runs (PACT-258): the text of each $( ) and backtick in it. Quotes in the
 * body are literal, but inside a $( ) they quote, so a ) in a quoted string doesn't close it; a backslash escapes.
 * @param {string} body @returns {string[]}
 */
function substitutionsIn(body) {
  const found = [];
  const len = body.length;
  for (let k = 0; k < len; k++) {
    const ch = body[k];
    if (ch === '\\') k++;
    else if (ch === '`') {
      const close = findClosingBacktick(body, k);
      if (close === -1) break;
      const inner = unescapeBacktickBody(body.slice(k + 1, close), false);
      if (inner.trim() !== '') found.push(inner);
      k = close;
    } else if (ch === '$' && body[k + 1] === '(') {
      const start = k + 2;
      let depth = 1;
      let j = start;
      for (; j < len && depth > 0; j++) {
        const c = body[j];
        if (c === '\\') j++;
        else if (c === "'") {
          const close = body.indexOf("'", j + 1);
          j = close === -1 ? len : close;
        } else if (c === '"') {
          j++;
          while (j < len && body[j] !== '"') j += body[j] === '\\' ? 2 : 1;
        } else if (c === '(') depth++;
        else if (c === ')') depth--;
      }
      const inner = body.slice(start, depth === 0 ? j - 1 : len);
      if (inner.trim() !== '') found.push(inner);
      k = j - 1;
    }
  }
  return found;
}

function extractPsSubexprs(body) {
  const spans = [];
  let k = 0;
  const len = body.length;
  while (k < len) {
    if (body[k] === '`' && k + 1 < len) {
      k += 2;
    } else if (body[k] === '$' && body[k + 1] === '(') {
      const start = k + 2;
      k = start;
      let depth = 1;
      let inDq = false;
      while (k < len && depth > 0) {
        const ch = body[k];
        if (inDq) {
          if (ch === '`' && k + 1 < len) k += 2;
          else if (ch === '"' && body[k + 1] === '"') k += 2;
          else if (ch === '"') { inDq = false; k++; }
          else if (ch === '$' && body[k + 1] === '(') { depth++; k += 2; }
          else k++;
        } else if (ch === '`' && k + 1 < len) {
          k += 2;
        } else if (ch === '<' && body[k + 1] === '#') {
          const close = body.indexOf('#>', k + 2);
          k = close === -1 ? len : close + 2;
        } else if (ch === '#') {
          while (k < len && body[k] !== '\n') k++;
        } else if (ch === '@' && (body[k + 1] === "'" || body[k + 1] === '"')) {
          let j = k + 2;
          while (j < len && (body[j] === ' ' || body[j] === '\t')) j++;
          if (j < len && (body[j] === '\n' || (body[j] === '\r' && body[j + 1] === '\n'))) {
            const q = body[k + 1];
            const close = body.indexOf(`\n${q}@`, j);
            k = close === -1 ? len : close + 3;
          } else {
            k++;
          }
        } else if (ch === "'") {
          k++;
          while (k < len) {
            if (body[k] === "'" && body[k + 1] === "'") k += 2;
            else if (body[k++] === "'") break;
          }
        } else if (ch === '"') {
          inDq = true;
          k++;
        } else if (ch === '(') {
          depth++;
          k++;
        } else if (ch === ')') {
          depth--;
          if (depth === 0) break;
          k++;
        } else {
          k++;
        }
      }
      spans.push(body.slice(start, k));
      if (k < len && body[k] === ')') k++;
    } else {
      k++;
    }
  }
  return spans;
}

/**
 * Tokenize `command` in one shell mode (`bash` true/false), tracking raw tokens,
 * separators, comments, heredocs/here-strings, nested `"$(...)"`, inline line
 * continuations, and quoting metadata.
 */
function tokenizeMode(command, bash, depth = 0) {
  const hasRawNewline = /[\r\n]/.test(command);
  const n = command.length;
  const segments = [];
  let hasAnySeparator = false;
  let tokens = [];
  let rawTokens = [];
  let tokenOffsets = [];
  let prevTokenQuoted = false;
  let prevTokenEscaped = false;
  let current = '';
  let curLast = '';
  let curPrev = '';
  let curHasSlash = false;
  let curHead = '';
  let curDashState = 0; // 0 = no, 1 = leading '-', 2 = valid ^-[A-Za-z][A-Za-z0-9_-]*$
  let curPsVarState = 1; // 0 = dead, 1 = start, 2 = '[', 3 = in '[...]', 4 = closed ']', 5 = matched (?:[...])*$
  let curBracketDepth = 0;
  let curPsVarBrace = false;
  let segPsPrefixState = 0; // 0 = 0+ [type] tokens, 1 = [type]* + 1 [type]*$var token, 2 = other
  let psCmdPosCursor = 0;
  let psCmdPosLocked = false;
  let tokStart = -1;
  let started = false;
  let curStartQuoted = false;
  let wasQuoted = false;
  let wasEscaped = false;
  let heredocs = [];
  let stopParse = false;
  let sawStopParse = false;
  let sawComment = false;
  let sawHeredoc = false;
  let sawHereString = false;
  let hasSubexprInDoubleQuotes = false;
  let hasExpandableHereStringWithDollar = false;
  let hasBashSubst = false;
  let hasDeepBacktick = false;
  let hasPsSubexpr = false;
  let hasEnvBraced = false;
  let hasDotNetEnv = false;
  let hasNonSemiSep = false;
  let hasEnclosingOrPipeOrBg = false;
  let hasControlKeyword = false;

  // Stack for quotes and nested `"$(...)"` plus arithmetic/brace tracking.
  let inDoubleQuote = false;
  const dqStack = []; // each entry: { tokens, rawTokens, tokenOffsets, prevTokenQuoted, prevTokenEscaped, current, tokStart, started, wasQuoted, wasEscaped, subParenDepth }
  const parenStack = []; // { kind: 'group', caseStack } | { kind: 'arith-pending' } | { kind: 'arith' }
  let arithDepth = 0;
  let psBraceDepth = 0;
  let psLiteralBraceDepth = 0;
  let lineIndex = null;

  const contLenAt = idx => {
    const ch = command[idx];
    if (bash ? ch !== '\\' : ch !== '`') return 0;
    if (command[idx + 1] === '\n') return 2;
    if (command[idx + 1] === '\r' && command[idx + 2] === '\n') return 3;
    return 0;
  };

  // The last newline search, reused while it still answers: no newline lies
  // from nlFrom up to nlAt (or up to the end, when nlAt is -1), so a search
  // from anywhere in that stretch finds nlAt again. Without it, a line of N
  // `<<` searches to the end of the command N times.
  let nlFrom = -1;
  let nlAt = -1;
  const hasClosingDelimiterAfter = (afterIdx, word, strip) => {
    if (nlFrom === -1 || afterIdx < nlFrom || (nlAt !== -1 && afterIdx > nlAt)) {
      nlFrom = afterIdx;
      nlAt = command.indexOf('\n', afterIdx);
    }
    if (nlAt === -1) return false;
    if (!lineIndex) lineIndex = buildLineIndex(command);
    const map = strip ? lineIndex.strippedLast : lineIndex.rawLast;
    const lastPos = map.get(word);
    return lastPos !== undefined && lastPos > nlAt;
  };

  const markUnquotedScan = (idx, lim) => {
    if (bash) {
      if ((command[idx] === '$' && command[idx + 1] === '(') || command[idx] === '`') hasBashSubst = true;
    } else {
      if (command[idx] === '$' && command[idx + 1] === '(') hasPsSubexpr = true;
      if (command[idx] === '$' && idx + 6 <= lim && command.slice(idx, idx + 6).toLowerCase() === '${env:') hasEnvBraced = true;
      if (command[idx] === '[' && /^\[(?:system\.)?environment\]::/i.test(command.slice(idx, idx + 26))) hasDotNetEnv = true;
    }
  };

  const stepPsVarChar = ch => {
    if (curPsVarState === 0 || curPsVarState === 5) return;
    if (curPsVarState === 1 || curPsVarState === 4) {
      if (ch === '$') {
        curPsVarState = 5;
      } else if (ch === '[') {
        curPsVarState = 2;
        curBracketDepth = 1;
      } else {
        curPsVarState = 0;
      }
      return;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      curPsVarState = 0;
      curBracketDepth = 0;
      return;
    }
    if (curPsVarState === 2) {
      if (ch === ']') {
        curPsVarState = 0;
        curBracketDepth = 0;
      } else if (ch === '[') {
        curBracketDepth = 2;
        curPsVarState = 3;
      } else {
        curPsVarState = 3;
      }
      return;
    }
    if (ch === '[') {
      curBracketDepth++;
    } else if (ch === ']') {
      curBracketDepth--;
      if (curBracketDepth === 0) curPsVarState = 4;
    }
  };

  const startToken = idx => {
    if (!started) {
      started = true;
      tokStart = idx;
    }
  };

  const addChar = ch => {
    if (curHead.length < 8) curHead += ch;
    if (curPsVarState !== 0 && curPsVarState !== 5) stepPsVarChar(ch);
    if (current.length === 0) {
      curDashState = ch === '-' ? 1 : 0;
    } else if (curDashState === 1) {
      curDashState = /[A-Za-z]/.test(ch) ? 2 : 0;
    } else if (curDashState === 2) {
      if (!/[A-Za-z0-9_-]/.test(ch)) curDashState = 0;
    }
    curPrev = curLast;
    curLast = ch;
    if (ch === '/' || ch === '\\') curHasSlash = true;
    current += ch;
  };

  const addStr = s => {
    const len = s.length;
    if (len === 0) return;
    if (curHead.length < 8) curHead += s.slice(0, 8 - curHead.length);
    for (let si = 0; si < len && curPsVarState !== 0 && curPsVarState !== 5; si++) {
      stepPsVarChar(s[si]);
    }
    if (current.length === 0) {
      curDashState = /^-[A-Za-z][A-Za-z0-9_-]*$/.test(s) ? 2 : (s === '-' ? 1 : 0);
    } else if (curDashState === 1) {
      curDashState = /^[A-Za-z][A-Za-z0-9_-]*$/.test(s) ? 2 : 0;
    } else if (curDashState === 2) {
      if (!/^[A-Za-z0-9_-]+$/.test(s)) curDashState = 0;
    }
    curPrev = len >= 2 ? s[len - 2] : curLast;
    curLast = s[len - 1];
    if (!curHasSlash && (s.includes('/') || s.includes('\\'))) curHasSlash = true;
    current += s;
  };

  const endToken = (rawEnd = -1) => {
    if (started) {
      if (!bash) {
        if (segPsPrefixState === 0 && !wasQuoted && curPsVarState === 4) {
          segPsPrefixState = 0;
        } else if (segPsPrefixState === 0 && !curStartQuoted && curPsVarState === 5) {
          segPsPrefixState = (current.endsWith('=') || current.endsWith(',')) ? 0 : 1;
        } else if (segPsPrefixState === 1 && !wasQuoted && (current === '=' || current === '+=' || current === ',')) {
          segPsPrefixState = 0;
        } else {
          segPsPrefixState = 2;
        }
      }
      const len = current.length;
      const unescapedWord = !wasQuoted && !wasEscaped;
      const prevUnescapedWord = !prevTokenQuoted && !prevTokenEscaped;
      if (unescapedWord && len >= 2 && len <= 8) {
        const lower = bash ? current : current.toLowerCase();
        if (CONTROL_KEYWORDS.has(lower)) {
          if (tokens.length === 0 || (prevUnescapedWord && CONTROL_OPENERS.has(bash ? tokens.at(-1) : tokens.at(-1).toLowerCase()))) {
            hasControlKeyword = true;
          }
        }
      }
      if (bash) {
        const topParen = parenStack.at(-1);
        if (topParen?.kind === 'group') {
          const topCase = topParen.caseStack.at(-1);
          if (unescapedWord && current === 'case' && (tokens.length === 0 || (prevUnescapedWord && CONTROL_OPENERS.has(tokens.at(-1))))) {
            topParen.caseStack.push({ seenIn: false, sawWord: false });
          } else if (topCase && !topCase.seenIn) {
            if (!topCase.sawWord) topCase.sawWord = true;
            else if (unescapedWord && current === 'in') topCase.seenIn = true;
          } else if (unescapedWord && current === 'esac' && topCase && topCase.seenIn && (tokens.length === 0 || (prevUnescapedWord && CONTROL_OPENERS.has(tokens.at(-1))))) {
            topParen.caseStack.pop();
          }
        }
      }
      tokens.push(current);
      rawTokens.push(unescapedWord && tokStart >= 0 && rawEnd - tokStart === len ? current : (tokStart >= 0 && rawEnd >= tokStart ? command.slice(tokStart, rawEnd) : current));
      tokenOffsets.push(tokStart);
      prevTokenQuoted = wasQuoted;
      prevTokenEscaped = wasEscaped;
    }
    current = '';
    curLast = '';
    curPrev = '';
    curHasSlash = false;
    curHead = '';
    curDashState = 0;
    curPsVarState = 1;
    curBracketDepth = 0;
    curPsVarBrace = false;
    tokStart = -1;
    started = false;
    curStartQuoted = false;
    wasQuoted = false;
    wasEscaped = false;
  };

  const endSegment = (sep, rawEnd = -1) => {
    endToken(rawEnd);
    if (tokens.length) {
      segments.push({ tokens, rawTokens, tokenOffsets, end: sep });
      tokens = [];
      rawTokens = [];
      tokenOffsets = [];
    }
    prevTokenQuoted = false;
    prevTokenEscaped = false;
    segPsPrefixState = 0;
    psCmdPosCursor = 0;
    psCmdPosLocked = false;
    if (sep) {
      hasAnySeparator = true;
      if (sep !== ';' && sep !== '\n') {
        hasNonSemiSep = true;
        if (sep === '|' || sep === '&' || sep === '(' || sep === ')' || sep === '{' || sep === '}') {
          hasEnclosingOrPipeOrBg = true;
        }
      }
    }
  };

  let i = 0;

  const consumeHeredocs = () => {
    for (const { word, strip, expands } of heredocs) {
      const from = i;
      let to = n;
      while (i < n) {
        const eol = command.indexOf('\n', i);
        const line = command.slice(i, eol === -1 ? n : eol).replace(/\r$/, '');
        const lineAt = i;
        i = eol === -1 ? n : eol + 1;
        if ((strip ? line.replace(/^\t+/, '') : line) === word) {
          to = lineAt;
          break;
        }
      }
      // PACT-258: a heredoc whose delimiter is unquoted expands its body, so each $( ) and backtick in it runs.
      if (expands && depth < 8) for (const inner of substitutionsIn(command.slice(from, to))) mergeSubMode(tokenizeMode(inner, true, depth + 1));
    }
    heredocs = [];
  };

  const mergeSubMode = sub => {
    for (const s of sub.segments) segments.push(s);
    hasNonSemiSep = true;
    hasEnclosingOrPipeOrBg = true;
    if (sub.hasControlKeyword) hasControlKeyword = true;
    if (sub.sawComment) sawComment = true;
    if (sub.sawHeredoc) sawHeredoc = true;
    if (sub.hasDeepBacktick) hasDeepBacktick = true;
    if (sub.hasRawNewline) { /* keep outer newline check separate */ }
    if (sub.hasSubexprInDoubleQuotes) hasSubexprInDoubleQuotes = true;
    if (sub.hasExpandableHereStringWithDollar) hasExpandableHereStringWithDollar = true;
    if (sub.hasEnvBraced) hasEnvBraced = true;
    if (sub.hasDotNetEnv) hasDotNetEnv = true;
    if (sub.hasPsSubexpr) hasPsSubexpr = true;
  };

  const isPsBlockHead = t0 => {
    if (t0 === undefined || t0.length > 15) return false;
    const l = t0.toLowerCase();
    return PS_BLOCK_PREFIXES.has(l) || l === 'function' || l === 'filter';
  };

  const isPsAtCmdPos = () => {
    if (tokens.length === 0) return true;
    if (psCmdPosLocked) return false;
    let idx = psCmdPosCursor;
    while (idx < tokens.length) {
      const t = tokens[idx];
      if (/^(?:\d*(?:>>?|<<<|<>|<)|&>>?)$/.test(t)) {
        if (tokens[idx + 1] === undefined) return false;
        idx += 2;
        psCmdPosCursor = idx;
        continue;
      }
      if (t === '<<' || /^(?:\d*(?:>>?|<<<|<>|<)|&>>?).+$/.test(t)) {
        idx++;
        psCmdPosCursor = idx;
        continue;
      }
      if (WRAPPERS.has(t) || (t.includes('=') && ASSIGNMENT.test(t))) {
        idx++;
        psCmdPosCursor = idx;
        continue;
      }
      const psNext = scanPsAssign(tokens, idx);
      if (psNext > idx) {
        idx = psNext;
        psCmdPosCursor = idx;
        continue;
      }
      const bt = base(t);
      let next = -1;
      let multiOk = true;
      if (bt === 'time') {
        const tw = scanTimeWrapper(tokens, idx);
        multiOk = !tw.unknownFlag;
        next = tw.next;
      } else if (t.length >= 3 && ENV_BIN.test(bt)) {
        const ev = scanEnvWrapper(tokens, idx);
        multiOk = !ev.hasSplit && !ev.unknownFlag;
        next = ev.next;
      } else if (TIMEOUT_BIN.test(bt)) {
        const tw = scanTimeoutWrapper(tokens, idx);
        multiOk = !tw.unknownFlag;
        next = tw.next;
      } else if (t.length >= 4 && MISE.test(bt)) {
        const mw = scanMiseWrapper(tokens, idx);
        multiOk = mw.matched && !mw.unknownFlag;
        next = mw.next;
      } else if (t.length >= 3 && NPX.test(bt)) {
        let k = idx + 1;
        while (tokens[k]?.startsWith('-')) k += tokens[k] === '-p' || tokens[k] === '--package' ? 2 : 1;
        next = k;
      }
      if (next !== -1) {
        if (!multiOk) {
          psCmdPosCursor = idx;
          psCmdPosLocked = true;
          return false;
        }
        idx = next;
        if (idx < tokens.length) psCmdPosCursor = idx;
        continue;
      }
      let k = idx;
      while (k < tokens.length && isPsTypeCast(tokens[k])) k++;
      if (k === tokens.length || (isPsVarPrefix(tokens[k]) && k === tokens.length - 1)) return false;
      psCmdPosCursor = idx;
      psCmdPosLocked = true;
      return false;
    }
    return true;
  };

  while (i < n) {
    const c = command[i];

    // Inside a double-quoted string (either top-level or nested inside `"$(...)"`)
    if (inDoubleQuote) {
      if (bash) {
        const cl = contLenAt(i);
        if (cl > 0) {
          i += cl;
          continue;
        }
        if (c === '"') {
          inDoubleQuote = false;
          i++;
          continue;
        }
        if (c === '\\' && i + 1 < n && (command[i + 1] === '"' || command[i + 1] === '\\' || command[i + 1] === '`')) {
          addChar(command[i + 1]);
          i += 2;
          continue;
        }
        if (c === '$' && command[i + 1] === '(') {
          hasBashSubst = true;
          parenStack.push(command[i + 2] === '(' ? { kind: 'arith-pending' } : { kind: 'group', caseStack: [] });
          dqStack.push({ tokens, rawTokens, tokenOffsets, prevTokenQuoted, prevTokenEscaped, current, curLast, curPrev, curHasSlash, curHead, curDashState, curPsVarState, curBracketDepth, curPsVarBrace, segPsPrefixState, psCmdPosCursor, psCmdPosLocked, tokStart, started, curStartQuoted, wasQuoted, wasEscaped, subParenDepth: 1 });
          inDoubleQuote = false;
          tokens = [];
          rawTokens = [];
          tokenOffsets = [];
          prevTokenQuoted = false;
          prevTokenEscaped = false;
          current = '';
          curLast = '';
          curPrev = '';
          curHasSlash = false;
          curHead = '';
          curDashState = 0;
          curPsVarState = 1;
          curBracketDepth = 0;
          curPsVarBrace = false;
          segPsPrefixState = 0;
          psCmdPosCursor = 0;
          psCmdPosLocked = false;
          tokStart = -1;
          started = false;
          curStartQuoted = false;
          wasQuoted = false;
          wasEscaped = false;
          hasNonSemiSep = true;
          hasEnclosingOrPipeOrBg = true;
          hasAnySeparator = true;
          i += 2;
          continue;
        }
        if (c === '`') {
          hasBashSubst = true;
          if (depth >= 8) {
            hasDeepBacktick = true;
            inDoubleQuote = false;
            endSegment('`', i);
            i++;
            continue;
          }
          const closeIdx = findClosingBacktick(command, i);
          if (closeIdx !== -1) {
            if (closeIdx > i + 1) {
              const inner = unescapeBacktickBody(command.slice(i + 1, closeIdx), true);
              if (inner.trim() !== '') mergeSubMode(tokenizeMode(inner, true, depth + 1));
            }
            addStr(command.slice(i, closeIdx + 1));
            i = closeIdx + 1;
            continue;
          }
        }
        addChar(c);
        i++;
      } else {
        const cl = contLenAt(i);
        if (cl > 0) {
          addChar('\n');
          i += cl;
          continue;
        }
        if (c === '`' && i + 1 < n) {
          addChar(command[i + 1]);
          i += 2;
          continue;
        }
        if (c === '"') {
          if (command[i + 1] === '"') {
            addChar('"');
            i += 2;
          } else {
            inDoubleQuote = false;
            i++;
          }
          continue;
        }
        if (c === '$' && command[i + 1] === '(') {
          hasSubexprInDoubleQuotes = true;
          hasPsSubexpr = true;
          parenStack.push({ kind: 'group', caseStack: [] });
          dqStack.push({ tokens, rawTokens, tokenOffsets, prevTokenQuoted, prevTokenEscaped, current, curLast, curPrev, curHasSlash, curHead, curDashState, curPsVarState, curBracketDepth, curPsVarBrace, segPsPrefixState, psCmdPosCursor, psCmdPosLocked, tokStart, started, curStartQuoted, wasQuoted, wasEscaped, subParenDepth: 1 });
          inDoubleQuote = false;
          tokens = [];
          rawTokens = [];
          tokenOffsets = [];
          prevTokenQuoted = false;
          prevTokenEscaped = false;
          current = '';
          curLast = '';
          curPrev = '';
          curHasSlash = false;
          curHead = '';
          curDashState = 0;
          curPsVarState = 1;
          curBracketDepth = 0;
          curPsVarBrace = false;
          segPsPrefixState = 0;
          psCmdPosCursor = 0;
          psCmdPosLocked = false;
          tokStart = -1;
          started = false;
          curStartQuoted = false;
          wasQuoted = false;
          wasEscaped = false;
          hasNonSemiSep = true;
          hasEnclosingOrPipeOrBg = true;
          hasAnySeparator = true;
          i += 2;
          continue;
        }
        if (c === '$' && i + 6 <= n && command.slice(i, i + 6).toLowerCase() === '${env:') hasEnvBraced = true;
        if (c === '[' && /^\[(?:system\.)?environment\]::/i.test(command.slice(i, i + 26))) hasDotNetEnv = true;
        addChar(c);
        i++;
      }
      continue;
    }

    if (stopParse) {
      if (c === '\n') {
        endSegment('\n', i);
        stopParse = false;
        i++;
        consumeHeredocs();
      } else if (c === ' ' || c === '\t' || c === '\r') {
        endToken(i);
        i++;
      } else {
        startToken(i);
        addChar(c);
        i++;
      }
      continue;
    }

    // Escaped backslash pairs in bash must run before line continuations and escaped quotes
    if (bash && c === '\\' && i + 1 < n && command[i + 1] === '\\') {
      startToken(i);
      wasEscaped = true;
      addChar('\\');
      i += 2;
      continue;
    }

    // Inline line continuation outside quotes, comments, here-strings, and stop-parsing
    const cl = contLenAt(i);
    if (cl > 0) {
      endToken(i);
      i += cl;
      continue;
    }

    if (!bash && !started && c === '-' && command.startsWith('--%', i) && (i + 3 === n || /[ \t\r\n]/.test(command[i + 3]))) {
      tokens.push('--%');
      rawTokens.push('--%');
      tokenOffsets.push(i);
      prevTokenQuoted = false;
      prevTokenEscaped = false;
      stopParse = true;
      sawStopParse = true;
      i += 3;
      continue;
    }

    // Unquoted backslash / backtick quote escapes outside quotes
    if (bash && c === '\\' && i + 1 < n && command[i + 1] !== '\n' && !(command[i + 1] === '\r' && command[i + 2] === '\n')) {
      startToken(i);
      wasEscaped = true;
      addChar(command[i + 1]);
      i += 2;
      continue;
    } else if (!bash && c === '`' && i + 1 < n) {
      startToken(i);
      addChar(command[i + 1]);
      i += 2;
      continue;
    }

    if (c === "'") {
      if (!started) curStartQuoted = true;
      startToken(i);
      wasQuoted = true;
      i++;
      while (i < n) {
        if (command[i] === "'") {
          if (!bash && command[i + 1] === "'") {
            addChar("'");
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          addChar(command[i++]);
        }
      }
    } else if (bash && c === '$' && command[i + 1] === "'") {
      if (!started) curStartQuoted = true;
      startToken(i);
      wasQuoted = true;
      i += 2;
      while (i < n) {
        if (command[i] === "'") {
          i++;
          break;
        } else if (command[i] === '\\' && i + 1 < n && (command[i + 1] === "'" || command[i + 1] === '\\')) {
          addChar(command[i + 1]);
          i += 2;
        } else {
          addChar(command[i++]);
        }
      }
    } else if (c === '"') {
      if (!started) curStartQuoted = true;
      startToken(i);
      wasQuoted = true;
      inDoubleQuote = true;
      i++;
    } else if (!bash && !started && c === '@' && (command[i + 1] === "'" || command[i + 1] === '"')) {
      let j = i + 2;
      while (j < n && (command[j] === ' ' || command[j] === '\t')) j++;
      if (j < n && (command[j] === '\n' || (command[j] === '\r' && command[j + 1] === '\n'))) {
        const q = command[i + 1];
        const close = command.indexOf(`\n${q}@`, j);
        const endIdx = close === -1 ? n : close + 3;
        if (q === '"') {
          const bodyStart = command[j] === '\r' ? j + 2 : j + 1;
          const bodyEnd = close === -1 ? n : close;
          const body = command.slice(bodyStart, bodyEnd);
          if (body.includes('$')) hasExpandableHereStringWithDollar = true;
          if (body.includes('$(') && depth < 8) {
            hasPsSubexpr = true;
            hasSubexprInDoubleQuotes = true;
            for (const sub of extractPsSubexprs(body)) {
              if (sub.trim() !== '') mergeSubMode(tokenizeMode(sub, false, depth + 1));
            }
          }
        }
        sawHereString = true;
        startToken(i);
        wasQuoted = true;
        addChar('@');
        i = endIdx;
      } else {
        startToken(i);
        addChar(c);
        i++;
      }
    } else if (arithDepth === 0 && (bash || (!started && !stopParse)) && c === '<' && command.startsWith('<<', i) && !command.startsWith('<<<', i)) {
      let j = i + 2;
      const strip = command[j] === '-';
      if (strip) j++;
      while (j < n && (command[j] === ' ' || command[j] === '\t')) j++;
      let delimiter = '';
      let inQuote = '';
      // Any quote or backslash in the delimiter keeps the body from expanding.
      let quotedDelimiter = false;
      while (j < n) {
        const ch = command[j];
        if (ch === "'" || ch === '"' || ch === '\\') quotedDelimiter = true;
        if (inQuote === "'") {
          if (ch === "'") {
            inQuote = '';
            j++;
          } else {
            delimiter += ch;
            j++;
          }
        } else if (inQuote === '"') {
          if (ch === '"') {
            inQuote = '';
            j++;
          } else if (ch === '\\' && j + 1 < n && (command[j + 1] === '"' || command[j + 1] === '\\' || command[j + 1] === '$' || command[j + 1] === '`')) {
            delimiter += command[j + 1];
            j += 2;
          } else {
            delimiter += ch;
            j++;
          }
        } else if (ch === "'" || ch === '"') {
          inQuote = ch;
          j++;
        } else if (ch === '\\' && j + 1 < n) {
          delimiter += command[j + 1];
          j += 2;
        } else if (/[\s;|&()<>]/.test(ch)) {
          break;
        } else {
          delimiter += ch;
          j++;
        }
      }
      if (bash || (delimiter !== '' && hasClosingDelimiterAfter(j, delimiter, strip))) {
        if (delimiter) {
          heredocs.push({ word: delimiter, strip, expands: !quotedDelimiter });
          sawHeredoc = true;
        }
        endToken(i);
        tokens.push('<<');
        rawTokens.push('<<');
        tokenOffsets.push(i);
        prevTokenQuoted = false;
        i = j;
      } else {
        startToken(i);
        addStr('<<');
        i += 2;
      }
    } else if (c === '\n') {
      endSegment('\n', i);
      i++;
      consumeHeredocs();
    } else if (!bash && command.startsWith('<#', i) && !started) {
      sawComment = true;
      const close = command.indexOf('#>', i + 2);
      i = close === -1 ? n : close + 2;
    } else if (c === '#' && !started) {
      sawComment = true;
      while (i < n && command[i] !== '\n') i++;
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endToken(i);
      i++;
    } else if (c === '(') {
      if (dqStack.length > 0) dqStack.at(-1).subParenDepth++;
      if (bash && parenStack.at(-1)?.kind === 'arith-pending') {
        parenStack.push({ kind: 'arith' });
        arithDepth++;
      } else if (bash && command[i + 1] === '(') {
        parenStack.push({ kind: 'arith-pending' });
      } else {
        parenStack.push({ kind: 'group', caseStack: [] });
      }
      endSegment('(', i);
      i++;
    } else if (c === ')') {
      const topParen = parenStack.at(-1);
      if (bash && topParen?.kind === 'group' && topParen.caseStack.at(-1)?.seenIn) {
        endSegment(')', i);
        i++;
        continue;
      }
      const top = parenStack.pop();
      if (top?.kind === 'arith') arithDepth = Math.max(0, arithDepth - 1);
      if (dqStack.length > 0) {
        const frame = dqStack.at(-1);
        frame.subParenDepth--;
        if (frame.subParenDepth === 0) {
          dqStack.pop();
          endSegment(')', i);
          tokens = frame.tokens;
          rawTokens = frame.rawTokens;
          tokenOffsets = frame.tokenOffsets;
          prevTokenQuoted = frame.prevTokenQuoted;
          prevTokenEscaped = frame.prevTokenEscaped;
          current = `${frame.current}$`;
          curPrev = frame.curLast;
          curLast = '$';
          curHasSlash = frame.curHasSlash;
          curHead = frame.curHead.length < 8 ? `${frame.curHead}$` : frame.curHead;
          curDashState = 0;
          curPsVarState = frame.curPsVarState;
          curBracketDepth = frame.curBracketDepth;
          curPsVarBrace = frame.curPsVarBrace;
          stepPsVarChar('$');
          segPsPrefixState = frame.segPsPrefixState;
          psCmdPosCursor = frame.psCmdPosCursor;
          psCmdPosLocked = frame.psCmdPosLocked;
          tokStart = frame.tokStart;
          started = frame.started;
          curStartQuoted = frame.curStartQuoted;
          wasQuoted = frame.wasQuoted;
          wasEscaped = frame.wasEscaped;
          inDoubleQuote = true;
          i++;
          continue;
        }
      }
      endSegment(')', i);
      i++;
    } else if (c === ';' || c === '|') {
      const sep = command.startsWith('||', i) ? '||' : c;
      endSegment(sep, i);
      i += sep.length;
    } else if (!bash && !curPsVarBrace && c === '=' && i + 1 < n && command[i + 1] !== "'" && command[i + 1] !== '"' && !/[ \t\r\n]/.test(command[i + 1]) && (
      (segPsPrefixState === 0 && started && !curStartQuoted && curPsVarState === 5) ||
      (segPsPrefixState === 1 && !wasQuoted && (!started || current === '+'))
    )) {
      if (started) {
        addChar('=');
        endToken(i + 1);
      } else {
        tokens.push('=');
        rawTokens.push('=');
        tokenOffsets.push(i);
        prevTokenQuoted = false;
        prevTokenEscaped = false;
        segPsPrefixState = 0;
      }
      i++;
    } else if (!bash && !curPsVarBrace && c === ',' && (command[i + 1] === '$' || command[i + 1] === '[') && (
      (segPsPrefixState === 0 && started && !curStartQuoted && curPsVarState === 5) ||
      (segPsPrefixState === 1 && !started && !wasQuoted)
    )) {
      if (started) {
        addChar(',');
        endToken(i + 1);
      } else {
        tokens.push(',');
        rawTokens.push(',');
        tokenOffsets.push(i);
        prevTokenQuoted = false;
        prevTokenEscaped = false;
        segPsPrefixState = 0;
      }
      i++;
    } else if (!bash && !curPsVarBrace && !curStartQuoted && curPsVarState === 5 && curLast === '$' && c === '{') {
      curPsVarBrace = true;
      startToken(i);
      addChar(c);
      i++;
    } else if (!bash && curPsVarBrace && c === '}') {
      curPsVarBrace = false;
      startToken(i);
      addChar(c);
      i++;
    } else if (c === '{' && (bash
      ? (!started && (i + 1 === n || /[\s;&|(){}]/.test(command[i + 1])))
      : (
        (wasQuoted && psBraceDepth > 0) ||
        (curLast !== '$' && !curHasSlash && (
          !started ||
          psBraceDepth > 0 ||
          current === '.' ||
          current === '@' ||
          (curPrev === '=' && curLast === '@') ||
          curLast === '=' ||
          curDashState === 2 ||
          /^(?:catch|trap)\[/i.test(curHead) ||
          (current.length <= 15 && PS_BLOCK_PREFIXES.has(current.toLowerCase())) ||
          isPsBlockHead(tokens[0])
        ))
      )
    )) {
      if (!bash) psBraceDepth++;
      endSegment('{', i);
      i++;
    } else if (c === '{' && !bash && psBraceDepth > 0) {
      psLiteralBraceDepth++;
      startToken(i);
      addChar(c);
      i++;
    } else if (c === '}' && !bash && psLiteralBraceDepth > 0) {
      psLiteralBraceDepth--;
      startToken(i);
      addChar(c);
      i++;
    } else if (c === '}' && (!started || (!bash && psBraceDepth > 0))) {
      if (!bash && psBraceDepth > 0) psBraceDepth--;
      endSegment('}', i);
      i++;
    } else if (c === '&') {
      if (curLast === '>' || command[i + 1] === '>') {
        startToken(i);
        addChar(c);
        i++;
      } else if (command.startsWith('&&', i)) {
        endSegment('&&', i);
        i += 2;
      } else if (tokens.length === 0 && !started) {
        tokens.push('&');
        rawTokens.push('&');
        tokenOffsets.push(i);
        prevTokenQuoted = false;
        i++;
      } else {
        endSegment('&', i);
        i++;
      }
    } else if (bash && c === '`') {
      hasBashSubst = true;
      if (depth >= 8) {
        hasDeepBacktick = true;
        endSegment('`', i);
        i++;
        continue;
      }
      const closeIdx = findClosingBacktick(command, i);
      if (closeIdx !== -1) {
        if (closeIdx > i + 1) {
          const inner = unescapeBacktickBody(command.slice(i + 1, closeIdx), false);
          if (inner.trim() !== '') mergeSubMode(tokenizeMode(inner, true, depth + 1));
        }
        startToken(i);
        addStr(command.slice(i, closeIdx + 1));
        i = closeIdx + 1;
      } else {
        startToken(i);
        addChar(c);
        i++;
      }
    } else if (!bash && c === '.' && !started && (command[i + 1] === "'" || command[i + 1] === '"') && isPsAtCmdPos()) {
      tokens.push('.');
      rawTokens.push('.');
      tokenOffsets.push(i);
      prevTokenQuoted = false;
      prevTokenEscaped = false;
      i++;
    } else {
      if (c === '$' || c === '`' || c === '[') markUnquotedScan(i, n);
      startToken(i);
      addChar(c);
      i++;
    }
  }

  endSegment(null, n);
  while (dqStack.length > 0) {
    const frame = dqStack.pop();
    tokens = frame.tokens;
    rawTokens = frame.rawTokens;
    tokenOffsets = frame.tokenOffsets;
    prevTokenQuoted = frame.prevTokenQuoted;
    current = `${frame.current}$`;
    curPrev = frame.curLast;
    curLast = '$';
    curHasSlash = frame.curHasSlash;
    curPsVarState = frame.curPsVarState;
    curBracketDepth = frame.curBracketDepth;
    curPsVarBrace = frame.curPsVarBrace;
    stepPsVarChar('$');
    segPsPrefixState = frame.segPsPrefixState;
    psCmdPosCursor = frame.psCmdPosCursor;
    psCmdPosLocked = frame.psCmdPosLocked;
    tokStart = frame.tokStart;
    started = frame.started;
    curStartQuoted = frame.curStartQuoted;
    wasQuoted = frame.wasQuoted;
    endSegment(null, n);
  }

  return {
    segments,
    hasAnySeparator,
    sawStopParse,
    sawComment,
    sawHeredoc,
    sawHereString,
    hasRawNewline,
    hasSubexprInDoubleQuotes,
    hasExpandableHereStringWithDollar,
    hasBashSubst,
    hasDeepBacktick,
    hasPsSubexpr,
    hasEnvBraced,
    hasDotNetEnv,
    hasNonSemiSep,
    hasEnclosingOrPipeOrBg,
    hasControlKeyword,
  };
}

/**
 * The command as segments of tokens. Backwards-compatible public export.
 */
export function segmentsOf(command, bash) {
  return tokenizeMode(command, bash).segments.map(s => s.tokens);
}

// Words that only wrap the command that follows them.
const WRAPPERS = new Set(['&', 'call', '.']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const ENV_BIN = /^env(?:\.exe)?$/i;
const MISE = /^mise(?:\.exe)?$/i;
const NPX = /^npx(?:\.cmd|\.exe)?$/i;
const TIMEOUT_BIN = /^timeout(?:\.exe)?$/i;
const base = t => t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\')) + 1);

/**
 * Parse `env` options starting at `start` (pointing to the `env` token).
 */
function scanEnvWrapper(tokens, start) {
  let i = start + 1;
  const ops = []; // { type: 'dir' | 'clear' | 'unset' | 'inline', val? }
  let splitArg = null;
  let hasSplit = false;
  let unknownFlag = false;

  while (tokens[i] !== undefined) {
    const t = tokens[i];
    if (ASSIGNMENT.test(t)) {
      ops.push({ type: 'inline', idx: i });
      i++;
      continue;
    }
    if (t === '--') {
      i++;
      break;
    }
    if (!t.startsWith('-')) break;
    if (t === '-' || t === '-i' || t === '--ignore-environment') {
      ops.push({ type: 'clear' });
      i++;
    } else if (t === '-0' || t === '--null' || t === '-v' || t === '--debug') {
      i++;
    } else if (t === '-u' || t === '--unset') {
      if (tokens[i + 1] === undefined) {
        unknownFlag = true;
        break;
      }
      ops.push({ type: 'unset', val: tokens[i + 1] });
      i += 2;
    } else if (t.startsWith('--unset=')) {
      ops.push({ type: 'unset', val: t.slice('--unset='.length) });
      i++;
    } else if (t === '-C' || t === '--chdir') {
      if (tokens[i + 1] === undefined) {
        unknownFlag = true;
        break;
      }
      ops.push({ type: 'dir', val: tokens[i + 1] });
      i += 2;
    } else if (t.startsWith('--chdir=')) {
      ops.push({ type: 'dir', val: t.slice('--chdir='.length) });
      i++;
    } else if (t === '-a' || t === '--argv0') {
      i += 2;
    } else if (t.startsWith('--argv0=')) {
      i++;
    } else if (t === '-S' || t === '--split-string') {
      hasSplit = true;
      splitArg = tokens[i + 1] ?? '';
      break;
    } else if (t.startsWith('--split-string=')) {
      hasSplit = true;
      splitArg = t.slice('--split-string='.length);
      break;
    } else if (/^-[A-Za-z0-9]+$/.test(t) || /^-[uCaS].+/.test(t)) {
      let k = 1;
      let bad = false;
      let step = 1;
      while (k < t.length) {
        const ch = t[k];
        if (ch === 'i' || ch === '0' || ch === 'v') {
          if (ch === 'i') ops.push({ type: 'clear' });
          k++;
        } else if (ch === 'u' || ch === 'C' || ch === 'a' || ch === 'S') {
          const val = k + 1 < t.length ? t.slice(k + 1) : tokens[i + 1];
          if (ch === 'u') {
            if (val === undefined) {
              bad = true;
              break;
            }
            ops.push({ type: 'unset', val });
            if (k + 1 >= t.length) step = 2;
          } else if (ch === 'C') {
            if (val === undefined) {
              bad = true;
              break;
            }
            ops.push({ type: 'dir', val });
            if (k + 1 >= t.length) step = 2;
          } else if (ch === 'a') {
            if (k + 1 >= t.length) step = 2;
          } else if (ch === 'S') {
            hasSplit = true;
            splitArg = val ?? '';
          }
          break;
        } else {
          bad = true;
          break;
        }
      }
      if (bad || hasSplit) {
        if (bad) unknownFlag = true;
        break;
      }
      i += step;
    } else {
      unknownFlag = true;
      break;
    }
  }
  return { next: i, ops, hasSplit, splitArg, unknownFlag };
}

function scanTimeWrapper(tokens, start) {
  let k = start + 1;
  while (k < tokens.length) {
    const tok = tokens[k];
    if (tok === '--') return { matched: true, unknownFlag: false, next: k + 1 };
    if (tok === '-p' || tok === '--portability') {
      k++;
      continue;
    }
    if (tok.startsWith('-')) return { matched: true, unknownFlag: true, next: k };
    break;
  }
  return { matched: true, unknownFlag: false, next: k };
}

function scanMiseWrapper(tokens, start) {
  let k = start + 1;
  const dirs = [];
  let unknownFlag = false;
  while (k < tokens.length) {
    const tok = tokens[k];
    if (tok === 'x' || tok === 'exec') break;
    if (tok === '-C' || tok === '--cd') {
      if (k + 1 >= tokens.length) { unknownFlag = true; break; }
      dirs.push(tokens[k + 1]);
      k += 2;
    } else if (tok.startsWith('-C') && tok.length > 2) {
      dirs.push(tok.slice(2));
      k++;
    } else if (tok.startsWith('--cd=')) {
      dirs.push(tok.slice('--cd='.length));
      k++;
    } else if (tok === '-E' || tok === '--env' || tok === '-j' || tok === '--jobs') {
      if (k + 1 >= tokens.length) { unknownFlag = true; break; }
      k += 2;
    } else if ((tok.startsWith('-E') && tok.length > 2) || tok.startsWith('--env=') || (tok.startsWith('-j') && tok.length > 2) || tok.startsWith('--jobs=')) {
      k++;
    } else if (tok === '-q' || tok === '--quiet' || tok === '-y' || tok === '--yes' || /^-[qy]+$/.test(tok)) {
      k++;
    } else if (tok.startsWith('-')) {
      unknownFlag = true;
      break;
    } else {
      break;
    }
  }
  if (unknownFlag) return { matched: true, unknownFlag: true, next: k, dirs };
  if (tokens[k] !== 'x' && tokens[k] !== 'exec') return { matched: false };
  k++;
  while (k < tokens.length) {
    const tok = tokens[k];
    if (tok === '--') {
      k++;
      break;
    }
    if (tok === '-C' || tok === '--cd') {
      if (k + 1 >= tokens.length || tokens[k + 1] === '--') { unknownFlag = true; break; }
      dirs.push(tokens[k + 1]);
      k += 2;
    } else if (tok.startsWith('-C') && tok.length > 2) {
      dirs.push(tok.slice(2));
      k++;
    } else if (tok.startsWith('--cd=')) {
      dirs.push(tok.slice('--cd='.length));
      k++;
    } else if (tok === '-E' || tok === '--env' || tok === '-j' || tok === '--jobs') {
      if (k + 1 >= tokens.length || tokens[k + 1] === '--') { unknownFlag = true; break; }
      k += 2;
    } else if ((tok.startsWith('-E') && tok.length > 2) || tok.startsWith('--env=') || (tok.startsWith('-j') && tok.length > 2) || tok.startsWith('--jobs=')) {
      k++;
    } else if (tok === '-q' || tok === '--quiet' || tok === '-y' || tok === '--yes' || tok === '--raw' || /^-[qy]+$/.test(tok) || tok.includes('@')) {
      k++;
    } else if (tok.startsWith('-')) {
      unknownFlag = true;
      break;
    } else {
      break;
    }
  }
  return { matched: true, unknownFlag, next: k, dirs };
}

function scanLeadingRedir(tokens, idx) {
  const tok = tokens[idx];
  if (tok === undefined) return idx;
  if (tok === '<<') return idx + 1;
  if (/^(?:\d*(?:>>?|<<<|<>|<)|&>>?)$/.test(tok)) {
    return tokens[idx + 1] !== undefined ? idx + 2 : idx + 1;
  }
  if (/^(?:\d*(?:>>?|<<<|<>|<)|&>>?).+$/.test(tok)) {
    return idx + 1;
  }
  return idx;
}

function scanTimeoutWrapper(tokens, start) {
  let k = start + 1;
  while (k < tokens.length) {
    const tok = tokens[k];
    if (tok === '--') {
      k++;
      break;
    }
    if (!tok.startsWith('-') || tok === '-') break;
    if (tok === '--foreground' || tok === '--preserve-status' || tok === '-v' || tok === '--verbose') {
      k++;
    } else if (tok === '-k' || tok === '--kill-after' || tok === '-s' || tok === '--signal') {
      if (k + 1 >= tokens.length) return { matched: true, unknownFlag: true, next: k };
      k += 2;
    } else if ((tok.startsWith('-k') && tok.length > 2) || tok.startsWith('--kill-after=') || (tok.startsWith('-s') && tok.length > 2) || tok.startsWith('--signal=')) {
      k++;
    } else {
      return { matched: true, unknownFlag: true, next: k };
    }
  }
  const dur = tokens[k];
  if (dur !== undefined) {
    if (/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[smhd]?$/i.test(dur) || /^inf(?:inity)?$/i.test(dur)) {
      k++;
    } else {
      return { matched: true, unknownFlag: true, next: k };
    }
  }
  return { matched: true, unknownFlag: false, next: k };
}

function scanBalancedBrackets(s, start) {
  let k = start;
  const n = s.length;
  while (k < n && s[k] === '[') {
    let depth = 1;
    let inner = 0;
    k++;
    while (k < n && depth > 0) {
      const ch = s[k++];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') return -1;
      if (ch === '[') {
        inner++;
        depth++;
      } else if (ch === ']') {
        depth--;
        if (depth === 0 && inner === 0) return -1;
      } else {
        inner++;
      }
    }
    if (depth !== 0) return -1;
  }
  return k;
}

const isPsTypeCast = t => t.length >= 3 && t[0] === '[' && t[t.length - 1] === ']' && scanBalancedBrackets(t, 0) === t.length;

function isPsVarPrefix(t) {
  if (t.length === 0) return false;
  if (t[0] === '$') return true;
  if (t[0] !== '[' || !t.includes(']')) return false;
  const after = scanBalancedBrackets(t, 0);
  return after !== -1 && t[after] === '$';
}

function scanPsAssign(tokens, i) {
  let k = i;
  while (k < tokens.length && isPsTypeCast(tokens[k])) k++;
  const v = tokens[k];
  if (v === undefined || !isPsVarPrefix(v)) return i;
  if (v.endsWith(',')) return k + 1;
  const op = tokens[k + 1];
  if (op === '=' || op === '+=' || op === ',') return k + 2;
  if (v.endsWith('=')) return k + 1;
  return i;
}

const FAST_LOWER_PROG_RE = /^[a-z0-9-]+$/;
const FAST_WRAPPER_WORDS = new Set(['env', 'time', 'timeout', 'mise', 'npx', 'call']);
/** The index of the program a segment runs, past its wrappers and the shell keywords before it; the segment's length when there is none. */
export function programAt(tokens) {
  let i = 0;
  for (;;) {
    const t = tokens[i];
    if (t === undefined) return tokens.length;
    if (COMMAND_OPENERS.has(t)) {
      i++;
      continue;
    }
    if (FAST_LOWER_PROG_RE.test(t) && !FAST_WRAPPER_WORDS.has(t)) return i;
    const redirNext = scanLeadingRedir(tokens, i);
    if (redirNext > i) {
      i = redirNext;
      continue;
    }
    if (WRAPPERS.has(t) || (t.includes('=') && ASSIGNMENT.test(t))) i++;
    else if (base(t) === 'time') {
      const tw = scanTimeWrapper(tokens, i);
      if (tw.unknownFlag) return i;
      i = tw.next;
    } else if (t.length >= 3 && ENV_BIN.test(base(t))) {
      const ev = scanEnvWrapper(tokens, i);
      if (ev.hasSplit || ev.unknownFlag) return i;
      i = ev.next;
    } else {
      const psNext = scanPsAssign(tokens, i);
      if (psNext > i) {
        i = psNext;
        continue;
      }
      if (TIMEOUT_BIN.test(base(t))) {
        const tw = scanTimeoutWrapper(tokens, i);
        if (tw.unknownFlag) return i;
        i = tw.next;
      } else if (t.length >= 4 && MISE.test(base(t))) {
        const mw = scanMiseWrapper(tokens, i);
        if (!mw.matched || mw.unknownFlag) return i;
        i = mw.next;
      } else if (t.length >= 3 && NPX.test(base(t))) {
        i++;
        while (tokens[i]?.startsWith('-')) i += tokens[i] === '-p' || tokens[i] === '--package' ? 2 : 1;
      } else return i;
    }
  }
}

/** A program word as a rule names it: no folder, no `@version`, no Windows extension, lower case. */
const programName = t => (FAST_LOWER_PROG_RE.test(t) ? t : base(t).replace(/@[^@]*$/, '').replace(/\.(?:exe|cmd|bat|ps1)$/i, '').toLowerCase());

/** Whether the words from `at` begin with the rule's, `*` standing for one or more words. */
function wordsMatch(tokens, at, words) {
  if (at >= tokens.length || programName(tokens[at]) !== words[0]) return false;
  const wLen = words.length;
  const tLen = tokens.length;
  if (wLen >= 2 && words[1] !== '*' && tokens[at + 1] !== words[1]) return false;
  let t = at + 1;
  let w = 1;
  while (w < wLen) {
    const gap = words[w] === '*';
    if (gap) w++;
    let end = w;
    while (end < wLen && words[end] !== '*') end++;
    const chunkLen = end - w;
    if (!gap) {
      if (t + chunkLen > tLen) return false;
      for (let k = 0; k < chunkLen; k++) {
        if (tokens[t + k] !== words[w + k]) return false;
      }
    } else {
      let s = t + 1;
      let matched = false;
      while (s + chunkLen <= tLen) {
        let ok = true;
        for (let k = 0; k < chunkLen; k++) {
          if (tokens[s + k] !== words[w + k]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          matched = true;
          break;
        }
        s++;
      }
      if (!matched) return false;
      t = s;
    }
    t += chunkLen;
    w = end;
  }
  return true;
}

/**
 * Whether the segment's text holds each part in order; with `wordEnd`, the last part ends a word; with `flagCluster`,
 * the last part, a short flag such as -t, also meets a cluster of short flags that holds its letter, such as -at or
 * -athgithub.com: the letters before it hold no h, which takes a value (gh's -h <host>), and anything may follow.
 */
function containsMatch(text, parts, wordEnd = false, flagCluster = false) {
  let from = 0;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    let at = text.indexOf(part, from);
    if (flagCluster && p === parts.length - 1 && at === -1) {
      return new RegExp(`(?<![\\w-])-[a-gi-z]*${part[1]}`, 'i').test(text.slice(from));
    }
    if (wordEnd && p === parts.length - 1) {
      while (at !== -1 && /[a-z0-9_]/i.test(text[at + part.length] ?? '')) at = text.indexOf(part, at + 1);
    }
    if (at === -1) return false;
    from = at + part.length;
  }
  return true;
}

// ------------------------------------------------------------ the identity rows (PACT-186, PACT-287)

/** A segment's text as an `anyCase` row reads it: lower-cased, with `gh.exe` read as gh. */
const anyCaseText = text => text.toLowerCase().replaceAll('gh.exe', 'gh');

// The wrappers programAt stops at when it can't read past them (an unknown option, env -S), and the ones it doesn't read
// past at all, each running the command after it in the same shell: the program they run is unknown, so a program row
// reads the whole segment as an unanchored row would.
const UNREAD_WRAPPERS = new Set(['env', 'time', 'timeout', 'mise', 'npx', 'sudo', 'doas', 'nohup', 'exec', 'command', 'builtin', 'xargs', 'nice', 'ionice', 'stdbuf', 'setsid', 'chrt', 'taskset', 'start-process', 'saps', 'invoke-expression', 'iex']);
/** The shells a segment can hand a command to as text, which the guard doesn't read. */
const SHELL_PROGRAMS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'pwsh', 'powershell', 'cmd', 'wsl']);

// ------------------------------------------------------------ mentions (PACT-427)

/** The kinds a contains row's `mention` may name: what a word that only mentions the row's text looks like depends on it. */
const MENTION_KINDS = Object.freeze(['variable', 'folder', 'name', 'code']);
const SEARCH_PROGRAMS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'sed', 'findstr', 'select-string', 'sls']);
/** Programs whose words are read as text. git can run one, as `git bisect run` does, which the threat model accepts. */
const TEXT_PROGRAMS = new Set(['git', 'gh', 'echo', 'printf', 'write-output', 'write-host']);
const READ_PROGRAMS = new Set(['ls', 'dir', 'cat', 'head', 'tail', 'wc', 'stat', 'diff', 'get-content', 'get-childitem', 'get-item', 'test-path', ...[...SEARCH_PROGRAMS].filter(p => p !== 'sed')]);
/** Programs whose words are files, so a quoted one with a space is a path, not text. */
const FILE_PROGRAMS = new Set([...READ_PROGRAMS, 'cp', 'mv', 'rm', 'del', 'cd', 'copy-item', 'move-item', 'remove-item']);
/** Programs, besides the wrappers and shells, whose quoted argument is code to run or a key store item's label. */
const QUOTED_USE_PROGRAMS = new Set(['eval', 'awk', 'gawk', 'security', 'secret-tool', 'cmdkey']);
const RUNTIME = /^(?:node|bun|deno|pythonw?[\d.]*|py|perl|ruby|php)$/;
/** A word that starts as a path does, on its own or as an option's value. */
const PATH_START = /^(?:-{0,2}[\w-]*[=:])?@?(?:[~/.$%\\]|[A-Za-z]:[\\/])/;
/** A redirect in a word whose quoted parts are taken out; one to another stream, as in 2>&1, is none. */
const REDIRECT = /[<>](?!&[\d-])/;
/** The words of gh and git whose value is a message, read behind `gh app-auth exec`: the program, its subcommand and the flag. */
const MESSAGE_FLAG = /^(?:gh (?:pr|issue|release) (?:-[bnt]|--(?:body|notes|title))|git (?:commit|tag) (?:-m|--message))$/;
/**
 * What a search program's flags say about its pattern: the next word is it, this word holds it, no other word is it (a
 * file or a flag spelled another way gives it, or none is taken), the next word is something else.
 */
const SEARCH_FLAGS = {
  pattern: /^(?:-[A-Za-z]{0,4}e|--regexp)$/,
  joined: /^(?:-e.|--regexp=|\/[cC]:)/,
  none: /^(?:-[A-Za-z\d]*[ef]|--(?:reg|exp)[a-z]*=|--files?(?:=|$)|\/[A-Za-z]*[cCgG]:)/,
  value: /^--(?:include|exclude(?:-dir)?)$/,
};
/** In rg and ag, a short flag whose value is the rest of the word, so an e or f in it is no flag. */
const VALUE_REST = /^-[A-Za-dh-su-z]*[gGtT]/;
const RG_VALUE = /^(?:-[gtT]|--(?:i?glob|type(?:-not)?|colou?r))$/;
const SELECT_STRING_FLAGS = {
  pattern: /^-pattern$/i,
  joined: /^-pattern:/i,
  none: /(?!)/,
  value: /^-(?:path|literalpath|include|exclude|encoding|context|culture|inputobject|erroraction|ea)$/i,
};
const reEscape = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The index of the program a mention is read by: past leading shell keywords and what programAt passes, past `gh app-auth exec` to the command it runs, and past an unread wrapper to a search program. @param {string[]} tokens */
function mentionProgramAt(tokens) {
  // A step of its own, over every shell keyword, so these rows refuse all they did before programAt had one. programAt can't
  // take this wider step: the word after `for` is a name, which a program row would refuse wrongly.
  let k = 0;
  while (k < tokens.length && (tokens[k] === '!' || CONTROL_KEYWORDS.has(tokens[k]))) k++;
  const at = k + programAt(tokens.slice(k));
  if (at < tokens.length && programName(tokens[at]) === 'gh' && tokens[at + 1] === 'app-auth' && tokens[at + 2] === 'exec') {
    const dashes = tokens.indexOf('--', at);
    return dashes === -1 ? tokens.length : dashes + 1;
  }
  if (at >= tokens.length || !UNREAD_WRAPPERS.has(programName(tokens[at]))) return at;
  const search = tokens.findIndex((t, i) => i > at && SEARCH_PROGRAMS.has(programName(t)));
  return search === -1 ? at : search;
}

/**
 * Which words are a search program's pattern, its name at `at`: each value of a pattern flag, or else the first word
 * that is no flag and no flag's value, a number after a flag being one. PowerShell's `a, b` is one value.
 * @param {string[]} tokens @param {string[]} raws @param {number} at @returns {Set<number>}
 */
function patternWords(tokens, raws, at) {
  const prog = programName(tokens[at]);
  const isPs = prog === 'select-string' || prog === 'sls';
  const flags = isPs ? SELECT_STRING_FLAGS : SEARCH_FLAGS;
  /** @type {Set<number>} */
  const found = new Set();
  const lastOf = (/** @type {number} */ i) => {
    while (isPs && raws[i]?.endsWith(',')) i++;
    return i;
  };
  const take = (/** @type {number} */ from) => {
    const end = lastOf(from);
    for (let i = from; i <= end; i++) found.add(i);
    return end;
  };
  let first = -1;
  let given = false;
  for (let i = at + 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (flags.pattern.test(t)) {
      given = true;
      i = take(i + 1);
    } else if (flags.joined.test(t)) {
      given = true;
      found.add(i);
    } else if (flags.none.test(t) && !((prog === 'rg' || prog === 'ag') && VALUE_REST.test(t))) given = true;
    else if ((prog === 'rg' ? RG_VALUE : isPs || /grep$/.test(prog) ? flags.value : /(?!)/).test(t)) i = lastOf(i + 1);
    else if (first === -1 && !t.startsWith('-') && !(/^\d+$/.test(t) && tokens[i - 1].startsWith('-')) && !(prog === 'findstr' && t.startsWith('/'))) {
      first = i;
      i = lastOf(i);
    }
  }
  if (!given && first !== -1) take(first);
  return found;
}

/**
 * A segment's text with the words that only mention a row's text left out: a search pattern, quoted text, the words of a
 * program that only handles text and, for a `code` row, of one that reads files. Any other word stays, so a
 * command it doesn't know is refused when it holds the text.
 * @param {string[]} tokens @param {string[]} raws the words as written, quotes included
 * @param {{ mention?: string, contains?: readonly string[] }} row
 */
function textInUse(tokens, raws, row) {
  const at = mentionProgramAt(tokens);
  const prog = at < tokens.length ? programName(tokens[at]) : '';
  const gitGrep = prog === 'git' ? tokens.indexOf('grep', at) : -1;
  const patterns = SEARCH_PROGRAMS.has(prog) ? patternWords(tokens, raws, at) : gitGrep > at ? patternWords(tokens, raws, gitGrep) : new Set();
  const name = reEscape(row.contains?.[0] ?? '');
  const inFolder = new RegExp(`[\\\\/]${name}|${name}[\\w*?{},.-]{0,64}[\\\\/]`);
  const bareFolder = new RegExp(`(?:^|[=@:])${name}(?:-data|[\\w-]*[*?{[].*)?$`);
  const expands = new RegExp(`(?:\\$\\{?(?:env:)?|%)${name}`, 'i');
  // The name after an escape, as in A=1\nNAME=x, starts a word too.
  const assigns = new RegExp(`(?:(?<!\\w)|(?<=[\\\\\`][nrt\\d]))${name}\\}?\\s*=`);
  const unquoted = raws.map(r => r.replace(/'[^']*'|"[^"]*"/g, ''));
  const redirected = unquoted.some(u => REDIRECT.test(u));
  const behindAppAuth = tokens[at - 1] === '--' && tokens.includes('app-auth');
  let runsText = false;
  return tokens.map((t, i) => {
    const opened = (FILE_PROGRAMS.has(prog) && !patterns.has(i)) || (i > 0 && RUNTIME.test(programName(tokens[i - 1])));
    const message = behindAppAuth && i > at && MESSAGE_FLAG.test(`${prog} ${tokens[at + 1]} ${tokens[i - 1]}`);
    const quoted = /\s/.test(t) && (!runsText || message) && !opened && !PATH_START.test(t) && !(row.mention === 'variable' && assigns.test(t));
    const p = programName(t);
    if (UNREAD_WRAPPERS.has(p) || SHELL_PROGRAMS.has(p) || QUOTED_USE_PROGRAMS.has(p) || (RUNTIME.test(p) && tokens[i + 1]?.startsWith('-'))) runsText = true;
    const known = i > at && (patterns.has(i) || TEXT_PROGRAMS.has(prog) || (row.mention === 'code' && READ_PROGRAMS.has(prog)));
    if (!known && !quoted) return t;
    if (REDIRECT.test(unquoted[i]) || (i > 0 && /[<>]&?$/.test(unquoted[i - 1]))) return t;
    if (row.mention === 'folder' && !quoted && (inFolder.test(t) || (prog === 'git' || prog === 'gh') && !patterns.has(i) && !/^-[SG]$/.test(tokens[i - 1]) && !t.startsWith('--grep=') && bareFolder.test(t))) return t;
    if (row.mention === 'variable' && ((expands.test(t) && !/^'[^']*'$/.test(raws[i])) || (redirected && assigns.test(t)))) return t;
    return '';
  }).join(' ');
}

/**
 * Whether a contains row meets a segment, whose text is `text`; one with a `mention` is read again without its mentions.
 * @param {any} row @param {string} text @param {string[]} tokens @param {string[]} raws
 */
const containsRowMet = (row, text, tokens, raws) => containsMatch(text, row.contains, row.wordEnd === true, row.flagCluster === true)
  && (!row.mention || containsMatch(textInUse(tokens, raws, row), row.contains));

/** A program's words after its name, read past any redirection between them (PACT-259): `gh 2>$null auth token` runs gh auth token. */
function wordsAfter(tokens, at) {
  const words = [];
  for (let i = at + 1; i < tokens.length;) {
    const next = scanLeadingRedir(tokens, i);
    if (next > i) i = next;
    else words.push(tokens[i++]);
  }
  return words;
}

/**
 * Whether a contains row anchored to a program (PACT-258) meets a segment: the segment runs that program, past its
 * wrappers, and the program's own words, read from its name, hold the row's parts with its first part at their start.
 * So `gh auth token` meets it, and the same words in a grep pattern, a string or a single-quoted here-string don't.
 * Where programAt stopped at a wrapper it can't read past, the segment's whole text is read as an unanchored row's is.
 * @param {{ program: string, contains: readonly string[], anyCase?: boolean, wordEnd?: boolean, flagCluster?: boolean }} row
 * @param {string[]} tokens @param {number} at @param {string} prog
 */
function programRowMet(row, tokens, at, prog) {
  const wrapped = UNREAD_WRAPPERS.has(prog);
  if (!wrapped && prog !== row.program) return false;
  // The segment's text, as the rows of one program read it, is built once per segment and reading.
  const key = `${wrapped ? '' : row.program}\0${at}\0${row.anyCase === true}`;
  let texts = PROGRAM_TEXTS.get(tokens);
  if (!texts) PROGRAM_TEXTS.set(tokens, (texts = new Map()));
  let text = texts.get(key);
  if (text === undefined) {
    text = wrapped ? tokens.join(' ') : [row.program, ...wordsAfter(tokens, at)].join(' ');
    if (row.anyCase) text = anyCaseText(text);
    texts.set(key, text);
  }
  if (wrapped) return containsMatch(text, row.contains, row.wordEnd === true, row.flagCluster === true);
  return text.startsWith(row.contains[0]) && containsMatch(text, row.contains, row.wordEnd === true, row.flagCluster === true);
}
/** @type {WeakMap<string[], Map<string, string>>} */
const PROGRAM_TEXTS = new WeakMap();

/**
 * The index of the first git, gh, gh-app-auth or git-credential-<helper> word after a wrapper or shell at `at`, or -1.
 * @param {string[]} tokens @param {number} at
 */
function innerProgramAt(tokens, at) {
  for (let j = at + 1; j < tokens.length; j++) {
    const p = programName(tokens[j]);
    if (p === 'git' || p === 'gh' || p === 'gh-app-auth' || p.startsWith('git-credential-')) return j;
  }
  return -1;
}

/** Whether a segment's text, read as anyCaseText does, holds `gh` as a word: a bare name, a path ending in /gh or \gh, or gh in a nested shell's string. */
const GH_WORD_RE = /(?<![a-z0-9_.-])gh(?![a-z0-9_.-])/;
/** Whether a segment's text, lower-cased with `git.exe` read as git, holds `git` as a word, as GH_WORD_RE holds gh. */
const GIT_WORD_RE = /(?<![a-z0-9_.-])git(?![a-z0-9_.-])/;
const gitWordText = (/** @type {string} */ text) => text.toLowerCase().replaceAll('git.exe', 'git');

const GIT_CONFIG_READ_FLAGS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l']);

/** The index of git's subcommand in a segment that runs git at `at`, past git's global options and redirections; the segment's length when there is none. */
function gitSubAt(tokens, at) {
  let i = at + 1;
  for (; i < tokens.length;) {
    const next = scanLeadingRedir(tokens, i);
    if (next > i) {
      i = next;
      continue;
    }
    const t = tokens[i];
    if (t === '-c' || GIT_GLOBAL_VALUE_OPTS.has(t)) i += 2;
    else if (!t.startsWith('-')) break;
    else i++;
  }
  return i;
}

/**
 * Whether git at `at` starts with Antigravity's form: `-c include.path=<the agent gitconfig>` right after git, its value
 * one whole token naming that file. `bashOfPs` is the bash reading of a PowerShell command, where a path written with
 * `\` reads with its separators dropped; the PowerShell reading still checks the path itself.
 * @param {string[]} tokens @param {number} at @param {string} gitconfig @param {boolean} isWin @param {boolean} [bashOfPs]
 */
function startsWithIncludeForm(tokens, at, gitconfig, isWin, bashOfPs = false) {
  const value = tokens[at + 2];
  if (tokens[at + 1] !== '-c' || typeof value !== 'string' || !value.startsWith(INCLUDE_FORM)) return false;
  const path = value.slice(INCLUDE_FORM.length);
  if (normComparePath(path, isWin) === normComparePath(gitconfig, isWin)) return true;
  return bashOfPs && normComparePath(path, isWin) === normComparePath(gitconfig.replace(/[\\/]/g, ''), isWin);
}

/**
 * What ends a command's words for good (PACT-441); null is the call's end. At any other end, a bracket, a brace or a
 * backtick, the shell may read more words than the segment holds.
 */
const WHOLE_ENDS = new Set([null, '\n', ';', '&&', '||', '|', '&', ')']);
/** The keys a plain `git config` may write, each with the values that pass: they name a repository or a branch, and git runs nothing from them. */
const PLAIN_CONFIG = Object.freeze([
  [/^remote\.[\w-]+\.url$/i, /^https:\/\/[A-Za-z0-9.-]+\/[\w.~/-]*$/],
  [/^branch\.[\w./@+-]+\.remote$/i, /^\w[\w.-]*$/],
  [/^branch\.[\w./@+-]+\.merge$/i, /^(?!-)[\w./-]+$/],
  [/^branch\.[\w./@+-]+\.description$/i, /^(?!-)/],
]);
/** Whether the words after `git config` are only a key of PLAIN_CONFIG, or one and a value that passes, with no flag but a `--local` before the key. */
function plainConfig(/** @type {string[]} */ args) {
  const set = args[0] === 'set';
  const [key, value, ...more] = args.slice(Number(set)).filter((a, i) => i > 0 || a !== '--local');
  return key !== undefined && more.length === 0 && !(set && value === undefined) && PLAIN_CONFIG.some(([k, v]) => k.test(key) && (value === undefined || v.test(value)));
}

/**
 * Whether a `gitConfig` row meets the segment: git's `-c <key>=` among its global options, a `git config` write on a
 * key, a section of those keys removed or renamed, or git's config opened in an editor. `skip` is how many tokens after
 * git the caller read as Antigravity's own form, which the row passes over. `whole` says the segment holds all of the
 * command's words, so a plain read or write (plainConfig) passes.
 */
function gitConfigRowMet(row, tokens, at, skip = 0, whole = false) {
  if (at >= tokens.length || programName(tokens[at]) !== 'git') return false;
  const keyed = key => {
    const k = key.split('=')[0].toLowerCase();
    return row.gitConfig.some(p => k.startsWith(p));
  };
  // A section removed or renamed meets the row when it holds one of the row's keys, or is one of them.
  const sectioned = (/** @type {string} */ section) => {
    const s = `${section.toLowerCase()}.`;
    return row.gitConfig.some((/** @type {string} */ p) => s.startsWith(p) || p.startsWith(s));
  };
  let i = at + 1 + skip;
  for (; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '-c') {
      if (keyed(tokens[i + 1] ?? '')) return true;
      i++;
    } else if (t.startsWith('-c')) {
      if (keyed(t.slice(2))) return true;
    } else if (GIT_GLOBAL_VALUE_OPTS.has(t)) i++;
    else if (!t.startsWith('-')) break;
  }
  // git clone sets config in the new repository with -c, --config and --config=.
  if (tokens[i] === 'clone') {
    for (let j = i + 1; j < tokens.length; j++) {
      const t = tokens[j];
      if (t === '--') break;
      if (t === '-c' || t === '--config') {
        if (keyed(tokens[j + 1] ?? '')) return true;
        j++;
      } else if (t.startsWith('--config=')) {
        if (keyed(t.slice(9))) return true;
      } else if (/^-c./.test(t) && keyed(t.slice(2))) return true;
    }
    return false;
  }
  if (tokens[i] !== 'config') return false;
  const args = tokens.slice(i + 1);
  if (whole && plainConfig(args)) return false;
  const words = args.filter(a => !a.startsWith('-'));
  if (args.includes('--edit') || args.includes('-e') || words[0] === 'edit') return true;
  if (args.includes('--remove-section') || args.includes('--rename-section') || words[0] === 'remove-section' || words[0] === 'rename-section') return words.some(sectioned);
  if (args.some(a => GIT_CONFIG_READ_FLAGS.has(a)) || words[0] === 'get' || words[0] === 'list') return false;
  return words.some(a => keyed(a));
}

// The programs whose arguments name shell variables they set or clear.
const SHELL_VAR_PROGRAMS = new Set(['export', 'unset', 'declare', 'typeset', 'local', 'readonly']);
const VAR_ASSIGNED = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/;
const PS_ENV_VAR = /^\$\{?env:([A-Za-z_][A-Za-z0-9_]*)\}?(.*)$/i;
const PS_ENV_PATH = /^env:[\\/]?(.*)$/i;
const SET_ENV_CALL = /\[\s*(?:system\.)?environment\s*\]\s*::\s*setenvironmentvariable\s*\(\s*["']?([^"',)\s]*)/gi;

/**
 * The variable names a segment sets or clears in the environment, in the forms a shell does it: `NAME=` before the
 * program, `env NAME=`, `env -u NAME`, `export`, `unset` and their kin, PowerShell's `$env:NAME =`, and an item
 * command on `Env:NAME` (Remove-Item, Set-Item and their aliases). A name may hold a wildcard.
 * GH_APP_AUTH_CONFIG cleared for one start of `agy` isn't counted (PACT-441): Antigravity's own check refuses every call
 * while it is set. That holds only when the clear is all that stands between `env` and `agy`, with no `mise` or `npx`
 * before, which can run something else under that name.
 * @param {string[]} tokens @param {number} at @param {string} prog @returns {string[]}
 */
function namesSet(tokens, at, prog) {
  const names = [];
  const envAt = prog === 'agy' ? tokens.findIndex(t => programName(t) === 'env') : -1;
  const startsAgy = envAt >= 0 && /^(?:-u ?|--unset[ =])GH_APP_AUTH_CONFIG$/.test(tokens.slice(envAt + 1, at).join(' ')) && !tokens.slice(0, envAt).some(t => ['mise', 'npx'].includes(programName(t)));
  const cleared = (/** @type {string} */ name) => {
    if (!startsAgy) names.push(name);
  };
  const readEnvArgs = (/** @type {number} */ from, /** @type {number} */ to, inEnv = false) => {
    for (let i = from; i < to; i++) {
      const t = tokens[i];
      const assigned = VAR_ASSIGNED.exec(t)?.[1];
      if (programName(t) === 'env') inEnv = true;
      // env with an emptied environment clears every name.
      if (inEnv && (t === '-i' || t === '-' || t === '--ignore-environment')) names.push('*');
      else if (assigned) names.push(assigned);
      else if (t === '-u' || t === '--unset') cleared(tokens[++i] ?? '');
      else if (/^-u./.test(t)) cleared(t.slice(2));
      else if (t.startsWith('--unset=')) cleared(t.slice(8));
    }
  };
  readEnvArgs(0, Math.min(at, tokens.length));
  if (prog === 'env') readEnvArgs(at + 1, tokens.length, true);
  if (SHELL_VAR_PROGRAMS.has(prog)) for (const t of tokens.slice(at + 1)) if (!t.startsWith('-')) names.push(t.split('=')[0]);
  for (let i = 0; i < tokens.length; i++) {
    const m = PS_ENV_VAR.exec(tokens[i]);
    if (m && (/^\s*[+?]*=/.test(m[2]) || (m[2] === '' && /^[+?]*=/.test(tokens[i + 1] ?? '')))) names.push(m[1]);
  }
  if (PS_ENV_ITEM_CMDS.has(prog)) {
    const args = tokens.slice(at + 1);
    let bare = false;
    for (const t of args) {
      const m = PS_ENV_PATH.exec(t);
      if (m && m[1] !== '') names.push(m[1]);
      else if (m) bare = true;
    }
    // `Env:` alone, with the name as another argument (-Name).
    if (bare) for (const a of args) if (!a.startsWith('-') && !PS_ENV_PATH.test(a)) names.push(a);
  }
  return names;
}

/** The names a command's .NET calls set, which the tokenizer doesn't keep in one segment. @param {string} command */
const namesSetByCall = command => [...command.matchAll(SET_ENV_CALL)].map(m => m[1]);

/**
 * Whether an `envSet` row meets a name: the row's name, or its stem where it ends in `*`, read as the rows are written;
 * a name with a wildcard meets the row when the two stems agree as far as the shorter goes.
 * @param {readonly string[]} patterns @param {string} name
 */
function envSetMet(patterns, name) {
  const n = name.toUpperCase();
  const wild = /[*?[]/.exec(n);
  return patterns.some(p => {
    const stem = p.endsWith('*') ? p.slice(0, -1) : null;
    if (wild) {
      const nStem = n.slice(0, wild.index);
      const pStem = stem ?? p;
      return pStem.startsWith(nStem) || (stem !== null && nStem.startsWith(stem));
    }
    return stem === null ? n === p : n.startsWith(stem);
  });
}

const APP_AUTH_NAMES = new Set(['app-auth', 'gh-app-auth']);
const HELP_WORDS = new Set(['help', '--help', '-h']);

/**
 * The words a segment gives gh-app-auth, or null when it doesn't run it: `gh app-auth …`, `gh ext[ension] exec
 * app-auth …`, or the program by its own name or path.
 * @param {string} prog @param {string[]} args
 */
function appAuthWords(prog, args) {
  if (prog === 'gh-app-auth') return args;
  if (prog !== 'gh') return null;
  const first = (args[0] ?? '').toLowerCase();
  if (APP_AUTH_NAMES.has(first)) return args.slice(1);
  if (['ext', 'extension', 'extensions'].includes(first) && args[1] === 'exec' && APP_AUTH_NAMES.has((args[2] ?? '').toLowerCase())) return args.slice(3);
  return null;
}

const APP_AUTH_REASON = `The pact's guard blocks this gh-app-auth call: a session runs only its exec, its list and its help. NEXT: run gh as ${GH_FORM}, or gh app-auth list to see the apps; every other gh-app-auth command is the owner's, in their own terminal.`;
const EXEC_CHILD_REASON = `The pact's guard blocks this gh app-auth exec: it runs gh and nothing else. NEXT: run ${GH_FORM}.`;
const GIT_ESCAPE_REASON = "The pact's guard blocks git rebase -x and --exec, --upload-pack, --receive-pack and push's --exec, in any spelling git takes: each runs a program, and git's push, fetch and pull run outside the sandbox. NEXT: run the git command without it.";

/**
 * Whether git's words take `rebase -x`/`--exec`, `--upload-pack`, `--receive-pack` or push's `--exec`:
 * spelled out in full on any subcommand, or shortened on push, fetch, pull and rebase. A mistake catch.
 */
function gitEscapeAt(/** @type {string[]} */ tokens, /** @type {number} */ at) {
  if (at >= tokens.length || programName(tokens[at]) !== 'git') return false;
  const words = tokens.slice(at + 1);
  const sub = words.find((w, i) => !w.startsWith('-') && !GIT_GLOBAL_VALUE_OPTS.has(words[i - 1] ?? ''));
  // git takes any unambiguous start of a long option's name, so on these `--rece=` is `--receive-pack=`;
  // on the rest, only the full name counts, so `git add --u` keeps meaning `--update`.
  const short = ['push', 'fetch', 'pull', 'rebase'].includes(sub ?? '');
  const named = (/** @type {string} */ n) => words.some(a => {
    const opt = a.startsWith('--') ? a.slice(2).split('=')[0] : '';
    return opt.length > 0 && (short ? n.slice(2).startsWith(opt) : opt === n.slice(2));
  });
  if (sub === 'rebase' && (named('--exec') || words.some(a => /^-[A-Za-z]*x/.test(a)))) return true;
  // push's --exec is another name for --receive-pack.
  if (sub === 'push' && named('--exec')) return true;
  return named('--upload-pack') || named('--receive-pack');
}

const GIT_CREDENTIAL_REASON = "The pact's guard blocks git credential fill, approve and reject, and git's credential helpers run by hand, which hand out or change a stored credential. NEXT: run the git command that needs it; git asks its helper itself.";

/**
 * Whether a segment runs git's credential plumbing: `git credential fill|approve|reject`, `git credential-<helper>`, or
 * a git-credential-<helper> program.
 * @param {string[]} tokens @param {number} at @param {string} prog
 */
function gitCredentialAt(tokens, at, prog) {
  if (prog.startsWith('git-credential-')) return true;
  if (prog !== 'git') return false;
  const sub = gitSubAt(tokens, at);
  const t = tokens[sub] ?? '';
  return (t === 'credential' && ['fill', 'approve', 'reject'].includes(tokens[sub + 1] ?? '')) || t.startsWith('credential-');
}

/**
 * The allow-list's answer to gh-app-auth's words (PACT-287 S3.D11): null for its help, its list, and an exec with at
 * most `--repo` before `--` whose child is gh, given as `child`; else a deny.
 * @param {string[]} words @returns {{ deny: GuardAnswer } | { child: string[] | null }}
 */
function appAuthAnswer(words) {
  if (words.length === 0 || HELP_WORDS.has(words[0]) || words[0] === 'list') return { child: null };
  if (words[0] !== 'exec') return { deny: { decision: 'deny', id: 'identity-app-auth', reason: APP_AUTH_REASON } };
  const rest = words.slice(1);
  if (rest.length === 1 && HELP_WORDS.has(rest[0])) return { child: null };
  const dashes = rest[0] === '--' ? 0 : rest[0] === '--repo' && rest.length > 2 ? 2 : rest[0]?.startsWith('--repo=') ? 1 : -1;
  if (dashes < 0 || rest[dashes] !== '--') return { deny: { decision: 'deny', id: 'identity-app-auth', reason: APP_AUTH_REASON } };
  const child = rest.slice(dashes + 1);
  if (child[0] !== 'gh') return { deny: { decision: 'deny', id: 'identity-token-reach', reason: EXEC_CHILD_REASON } };
  return { child };
}

/** Whether gh's words only print its help or version, or list gh-app-auth's apps, none of which reaches GitHub: read from the first word alone. */
const ghLocalOnly = (/** @type {string[]} */ args) => args.length === 0 || ['help', 'version', '--help', '--version', '-h'].includes(args[0]) || (args[0] === 'app-auth' && (args.length === 1 || args[1] === 'list' || HELP_WORDS.has(args[1]) || (args.length === 3 && args[1] === 'exec' && HELP_WORDS.has(args[2]))));
/** Whether git's words only print its help or version. */
const gitLocalOnly = (/** @type {string[]} */ args) => ['--version', 'version', '--help', 'help'].includes(args[0] ?? '');

const antigravityGhReason = () => `The pact's guard blocks this gh call in Antigravity: gh reaches GitHub here only as the app, through gh-app-auth. NEXT: run it as ${GH_FORM}; gh help, gh --version and gh app-auth list run as they are.`;
/** @param {string} gitconfig */
const antigravityGitReason = gitconfig => `The pact's guard blocks this git call in Antigravity: git runs here only with the agent gitconfig included first. NEXT: run it as ${gitForm(gitconfig.replaceAll('\\', '/'))}, that -c first and its value one token; git --version and git help run as they are.`;

// ------------------------------------------------------------ the identity state (PACT-287)

/** Each provider's harness by the name its owner knows it by, for a refusal's next step. */
const HARNESS_NAMES = Object.freeze({ claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' });

/** The placeholder login the install writes as the gh config folder's hosts.yml: install-core's GH_PLACEHOLDER_HOSTS, held equal by a test. */
export const GH_PLACEHOLDER_HOSTS = 'github.com:\n    user: pact-no-login\n    oauth_token: pact-no-login\n    git_protocol: https\n';
const GH_HOSTS_MAX = 4096;

/**
 * Whether the gh config folder's hosts.yml is still the placeholder: a regular file, not a link, at most 4 KB, whose
 * bytes are the placeholder's. Without it, gh falls back to the owner's own login.
 * @param {string} ghConfig
 */
function ghHostsIntact(ghConfig) {
  const file = `${ghConfig}/hosts.yml`;
  try {
    const st = lstatSync(file);
    if (!st.isFile() || st.size > GH_HOSTS_MAX) return false;
    return readFileSync(file, 'utf8') === GH_PLACEHOLDER_HOSTS;
  } catch {
    return false;
  }
}

/**
 * Whether the gh config folder holds hosts.yml and nothing else: gh reads a config.yml there before hosts.yml, so any
 * other file may stand in for the placeholder. A read that fails is not the placeholder alone.
 * @param {string} ghConfig
 */
function ghConfigHoldsHostsOnly(ghConfig) {
  try {
    const st = lstatSync(ghConfig);
    if (st.isSymbolicLink() || !st.isDirectory()) return false;
    const names = readdirSync(ghConfig);
    return names.length === 1 && names[0] === 'hosts.yml';
  } catch {
    return false;
  }
}

/** The agent gitconfig's marker line: install-core's IDENTITY_OWNER_MARKER, held equal by a test. */
export const IDENTITY_OWNER_MARKER = '# pact: the lines below are yours; setup and refresh keep them';

/** The agent gitconfig split at its marker: install-core's identityGitconfigSplit, held equal by a test. */
export function identityGitconfigSplit(text) {
  const whole = text.replaceAll('\r\n', '\n');
  const end = `\n${IDENTITY_OWNER_MARKER}\n`;
  const at = whole.indexOf(end);
  return at < 0 ? { pact: whole, owner: '', marked: false } : { pact: whole.slice(0, at + end.length), owner: whole.slice(at + end.length), marked: true };
}

/**
 * The sections in the owner's lines below the marker that the install refuses: install-core's
 * identityOwnerLinesRefused, held equal by a test. Section names only, never a subsection or a value.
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
/** Whether a credential URL is https and one plain host other than github.com, with no user, port, path or wildcard. */
const otherHttpsHost = u => {
  const m = /^https:\/\/([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)\/?$/.exec(u);
  if (!m) return false;
  const host = m[1].toLowerCase();
  return host !== 'github.com' && !host.endsWith('.github.com');
};

/** The record of what the identity step wrote, in the pact folder: install-core's IDENTITY_RECORD_REL. */
const IDENTITY_RECORD = 'identity.json';
const RECORD_MAX = 64 * 1024;
const APP_CONFIG_MAX = 64 * 1024;
/** gh-app-auth's own folder under the home folder, where Antigravity's config is its default: install-core's GH_APP_AUTH_DATA_REL. */
const GH_APP_AUTH_DATA_REL = '.config/gh/extensions/gh-app-auth';
const sha256 = (/** @type {Buffer | string} */ data) => createHash('sha256').update(data).digest('hex');

/** A regular file's bytes, at most `max`; null for one that is missing, a link, not a file, too big or unreadable. */
function readRegular(path, max) {
  try {
    const st = lstatSync(path);
    if (st.isSymbolicLink() || !st.isFile() || st.size > max) return null;
  } catch {
    return null;
  }
  return readBoundedBytes(path, max);
}

/** One provider's entry of the record: its two sha256 values, or null for a record that is missing or not well formed. */
function recordedFor(pactDir, provider) {
  const bytes = readRegular(`${pactDir}/${IDENTITY_RECORD}`, RECORD_MAX);
  let doc;
  try {
    doc = bytes === null ? null : JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
  const e = isPlainObject(doc) && Object.hasOwn(doc, provider) ? doc[provider] : null;
  const hex = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  return sameKeys(e, ['gitconfig', 'config']) && hex(e.gitconfig) && hex(e.config) ? e : null;
}

/** The token keys, each of which the install sets empty. */
const TOKEN_KEYS = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']);
/** The keys the install leaves unset, which would bring in config git reads. */
const UNSET_GIT_KEYS = Object.freeze(['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_SYSTEM']);
const OTHER_APP_KEYS = 'a GH_APP_ key besides GH_APP_AUTH_CONFIG';
const isOtherAppKey = (/** @type {string} */ k) => /^GH_APP_/i.test(k) && k.toUpperCase() !== 'GH_APP_AUTH_CONFIG';

/**
 * What the install wrote for a provider's environment, as tests on each key's value (PACT-287 S3.D7): the paths
 * compared as paths are, the empty keys empty or not set.
 * @param {string} pactDir @param {string} provider @param {boolean} isWin
 * @returns {[string, (v: string | undefined) => boolean][]}
 */
function wantedEnv(pactDir, provider, isWin) {
  const path = (/** @type {string} */ want) => (/** @type {string | undefined} */ v) => typeof v === 'string' && v !== '' && normComparePath(v, isWin) === normComparePath(want, isWin);
  const exact = (/** @type {string} */ want) => (/** @type {string | undefined} */ v) => v === want;
  const empty = (/** @type {string | undefined} */ v) => v === undefined || v === '';
  return [
    ['GIT_CONFIG_GLOBAL', path(`${pactDir}/gh-app-${provider}.gitconfig`)],
    ['GIT_TERMINAL_PROMPT', exact('0')],
    ['GCM_INTERACTIVE', exact('never')],
    ['GIT_ASKPASS', empty],
    ['GH_CONFIG_DIR', path(`${pactDir}/gh-config`)],
    ...TOKEN_KEYS.map(k => /** @type {[string, (v: string | undefined) => boolean]} */ ([k, empty])),
    ['GH_APP_AUTH_CONFIG', path(`${pactDir}/gh-app-auth/${provider}.yml`)],
  ];
}

/** Codex's config file, under the home the pact folder sits in, where the install writes its environment. */
const CODEX_CONFIG = '.codex/config.toml';
const CODEX_CONFIG_MAX = 1024 * 1024;
/** A project config file's limit, checked before it is parsed (PACT-315 D5a). */
const CODEX_PROJECT_MAX = 64 * 1024;

/** The TOML parser that wouldn't load: `next` is the NEXT: line the deny ends with (PACT-315 D4). */
class TomlMissing extends Error {
  constructor(/** @type {string} */ next) {
    super('the TOML parser would not load');
    this.next = next;
  }
}
/** @type {((text: string) => any) | null} */
let parseOnce = null;

/**
 * The TOML parser, smol-toml, loaded through the pact's one loader, `deps-load.mjs` beside the guard's folder, only
 * when a Codex call's state check first needs it: Claude Code's and Antigravity's calls load neither. TomlMissing when
 * either won't load: with the loader there, its DEPS_NEXT; with no loader, the install is damaged, so the state
 * check's own NEXT.
 */
function tomlParser() {
  if (parseOnce !== null) return parseOnce;
  let loader;
  try {
    loader = process.getBuiltinModule('node:module').createRequire(import.meta.url)('../deps-load.mts');
  } catch {
    throw new TomlMissing(STATE_NEXT);
  }
  try {
    parseOnce = loader.depsRequire('smol-toml').parse;
  } catch {
    throw new TomlMissing(loader.DEPS_NEXT);
  }
  return /** @type {(text: string) => any} */ (parseOnce);
}

/**
 * A config file's values as the TOML parser reads them: each table an object with no prototype, so a key such as
 * `__proto__` is an ordinary key. Null for bytes that aren't UTF-8 or text the parser refuses (a lone carriage return
 * included, as TOML and Codex's reader refuse it). TomlMissing goes to the caller. The parser's message is dropped: it
 * can quote the file, whose set table can hold a secret.
 * @param {Buffer} bytes @returns {Record<string, any> | null}
 */
function tomlValues(bytes) {
  const parse = tomlParser();
  try {
    return parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

/** Whether a parsed TOML value is a table. @param {unknown} v @returns {v is Record<string, any>} */
const isTable = v => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

/**
 * Whether any key in a parsed TOML value, at any depth (tables, inline tables, and tables in arrays), passes `test`.
 * @param {unknown} value @param {(key: string) => boolean} test
 */
function tomlAnyKey(value, test) {
  const stack = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (Array.isArray(v)) for (const x of v) stack.push(x);
    else if (isTable(v))
      for (const [k, x] of Object.entries(v)) {
        if (test(k)) return true;
        stack.push(x);
      }
  }
  return false;
}

/**
 * Codex's config file as its environment reads (PACT-254 S5.2, PACT-260, PACT-315 D5): the
 * `shell_environment_policy.set` table's strings (any other value as null), the root `allow_login_shell` as its value,
 * and the keys an include list or "include" filters keep; an include list or filters that aren't strings, or a policy
 * that isn't a table, leave the includes unread. Null for a file that is missing, a link, too big, or unreadable as
 * TOML. TomlMissing goes to the caller.
 * @param {string} home
 */
function codexPolicy(home) {
  const bytes = readRegular(`${home}/${CODEX_CONFIG}`, CODEX_CONFIG_MAX);
  if (bytes === null) return null;
  const root = tomlValues(bytes);
  if (root === null) return null;
  /** @type {Map<string, string | null>} */
  const set = new Map();
  /** @type {string[]} */
  const includes = [];
  let includesUnread = false;
  const policy = root.shell_environment_policy;
  if (isTable(policy)) {
    const table = policy.set;
    if (isTable(table)) for (const [k, v] of Object.entries(table)) set.set(k, typeof v === 'string' ? v : null);
    if (Object.hasOwn(policy, 'include_only')) {
      const list = policy.include_only;
      if (Array.isArray(list) && list.every(p => typeof p === 'string')) includes.push(...list);
      else includesUnread = true;
    }
    if (Object.hasOwn(policy, 'filters')) {
      const filters = policy.filters;
      if (!isTable(filters)) includesUnread = true;
      else
        for (const [k, v] of Object.entries(filters)) {
          if (v === 'include') includes.push(k);
          else if (v !== 'exclude') includesUnread = true;
        }
    }
  } else if (policy !== undefined) includesUnread = true;
  return { set, login: root.allow_login_shell, includes, includesUnread };
}

/**
 * What differs from the agent identity the install wrote for a provider (PACT-287 S3.D11), by name, never a value: []
 * when nothing does. Claude Code's environment is the hook's own; Codex's is its config file's, which its shells get.
 * In both: the env keys as written, no other GH_APP_ key, none of the keys that bring in config, the placeholder
 * login alone in the gh config folder, the agent gitconfig a regular file whose pact part has the recorded sha256 and
 * whose owner lines pass the install's rule, and the provider's gh-app-auth config as recorded. Codex's also: no
 * project config file between the call's folder and its repository's root that sets the shell's environment. In
 * Antigravity, which has no environment of the install's: no GH_APP_ key, the agent gitconfig as in the others, and
 * gh-app-auth's default config as recorded.
 * @param {{ provider: string, pactDir: string, env: object, isWin: boolean, cwd?: string }} opts @returns {string[]}
 */
function identityStateLost({ provider, pactDir, env, isWin, cwd }) {
  const lost = [];
  const home = dirname(pactDir);
  const keys = Object.keys(env ?? {}).filter(k => typeof env[k] === 'string' && env[k] !== '');
  const record = recordedFor(pactDir, provider);
  if (record === null) lost.push(IDENTITY_RECORD);
  const gitconfigName = `gh-app-${provider}.gitconfig`;
  const gitconfig = readRegular(`${pactDir}/${gitconfigName}`, GITCONFIG_MAX);
  if (gitconfig === null) lost.push(gitconfigName);
  const configName = provider === 'antigravity' ? "gh-app-auth's default config" : `gh-app-auth/${provider}.yml`;
  const config = readRegular(provider === 'antigravity' ? `${home}/${GH_APP_AUTH_DATA_REL}/config.yml` : `${pactDir}/gh-app-auth/${provider}.yml`, APP_CONFIG_MAX);
  if (config === null || (record !== null && sha256(config) !== record.config)) lost.push(configName);
  if (keys.some(isOtherAppKey)) lost.push(OTHER_APP_KEYS);
  if (gitconfig !== null) {
    const split = identityGitconfigSplit(gitconfig.toString('utf8'));
    if (!split.marked || (record !== null && sha256(split.pact) !== record.gitconfig)) lost.push(`${gitconfigName}'s pact part`);
    if (identityOwnerLinesRefused(split.owner).length > 0) lost.push(`${gitconfigName}'s lines below its marker`);
  }
  if (provider === 'antigravity') {
    if (getEnvVar(env, 'GH_APP_AUTH_CONFIG', isWin)) lost.push('GH_APP_AUTH_CONFIG');
    return lost;
  }
  for (const k of UNSET_GIT_KEYS) if (keys.some(e => (isWin ? e.toUpperCase() === k : e === k))) lost.push(k);
  const ghConfig = `${pactDir}/gh-config`;
  if (!ghConfigHoldsHostsOnly(ghConfig) || !ghHostsIntact(ghConfig)) lost.push('gh-config/hosts.yml');
  const wanted = wantedEnv(pactDir, provider, isWin);
  if (provider === 'claude') {
    for (const [k, ok] of wanted) if (!ok(getEnvVar(env, k, isWin))) lost.push(k);
    return lost;
  }
  const policy = codexPolicy(home);
  if (policy === null) return [...lost, 'config.toml'];
  // The install writes every key into the table, the empty ones as "".
  for (const [k, ok] of wanted) {
    const v = policy.set.get(k);
    if (typeof v !== 'string' || !ok(v)) lost.push(k);
  }
  for (const [k, v] of policy.set) if ((UNSET_GIT_KEYS.includes(k) || isOtherAppKey(k)) && v !== '') lost.push(isOtherAppKey(k) ? OTHER_APP_KEYS : k);
  if (policy.login !== false) lost.push('allow_login_shell');
  if (policy.includesUnread || (policy.includes.length > 0 && wanted.some(([k]) => !policy.includes.some(p => envGlob(p, k))))) lost.push('include_only');
  if (projectPolicySet(cwd, home)) lost.push(PROJECT_CODEX_CONFIG);
  return [...new Set(lost)];
}

const PROJECT_CODEX_CONFIG = "a project's .codex/config.toml";
/** The key segments that, at any depth in a project config file, set the shell's environment or the login shell (PACT-315 D5a). */
const PROJECT_POLICY_KEYS = Object.freeze(['shell_environment_policy', 'allow_login_shell']);
const PROJECT_DEPTH_MAX = 64;

/**
 * Whether a project config file Codex reads over the home one names the shell's environment or the login shell: each
 * `.codex/config.toml` from the call's folder up to its repository's root (the first folder holding `.git`), or to the
 * filesystem's root outside a repository, the home folder's own left out. A file counts when any key segment in it, at
 * any depth and with its escapes decoded, is one of those two (PACT-315 D5a); one that can't be read, is over 64 KiB or
 * that the parser refuses counts too, and so does a call with no absolute folder. TomlMissing goes to
 * the caller, which denies.
 * @param {string | undefined} cwd @param {string} home
 */
function projectPolicySet(cwd, home) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return true;
  const homeDir = resolve(home);
  let dir = resolve(cwd);
  for (let depth = 0; depth < PROJECT_DEPTH_MAX; depth++) {
    if (dir !== homeDir) {
      const file = join(dir, '.codex', 'config.toml');
      let st = null;
      try {
        st = lstatSync(file);
      } catch {}
      if (st !== null) {
        const bytes = readRegular(file, CODEX_PROJECT_MAX);
        const values = bytes === null ? null : tomlValues(bytes);
        if (values === null || tomlAnyKey(values, k => PROJECT_POLICY_KEYS.includes(k))) return true;
      }
    }
    if (existsSync(join(dir, '.git'))) return false;
    const up = dirname(dir);
    if (up === dir) return false;
    dir = up;
  }
  return true;
}

/** The fixed reason for a call refused by the state check: the keys and files, never a value. */
const STATE_NEXT = "NEXT: stop and tell the owner; they run the install's dry run and then its apply in their own terminal, and restart this session.";
/** For Antigravity's one lost name an install can't mend: it sets no GH_APP_AUTH_CONFIG there, so another app's session passed it on. */
const INHERITED_NEXT = 'NEXT: GH_APP_AUTH_CONFIG came from the program that started this session, and an install cannot clear it. Stop and tell the owner; they start Antigravity on its own, not from another app, or that app starts it with the variable cleared, in a Bash shell: env -u GH_APP_AUTH_CONFIG agy <args>.';
const stateReason = (/** @type {string[]} */ lost, /** @type {string} */ provider, next = STATE_NEXT) => `The pact's guard blocks this call: ${HARNESS_NAMES[/** @type {'claude'} */ (provider)]}'s agent identity is not as the install wrote it (${lost.join(', ')}). ${next}`;

// ------------------------------------------------------------ rule table parsing

const ID_RE = /^[a-z0-9-]{1,64}$/;
const WHY_MAX = 400;
const isWords = v => Array.isArray(v) && v.length > 0 && v.every(w => typeof w === 'string' && w !== '');
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const sameKeys = (o, keys) => isPlainObject(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

const SHAPES = {
  words: v => isWords(v) && v[0] !== '*' && v.at(-1) !== '*',
  contains: isWords,
  gitConfig: isWords,
  // Variable names, a trailing `*` standing for any end.
  envSet: v => isWords(v) && v.every(w => /^[A-Z_][A-Z0-9_]*\*?$/.test(w)),
};
// The programs a contains row may be anchored to (PACT-258): the row then meets only a segment that runs that program.
const ROW_PROGRAMS = Object.freeze(['gh', 'git']);

function validateRules(rules) {
  if (!Array.isArray(rules)) fail('table');
  for (const r of rules) {
    const ok = isPlainObject(r) && typeof r.id === 'string' && ID_RE.test(r.id) && (r.decision === 'deny' || r.decision === 'ask');
    const kinds = ok ? Object.keys(SHAPES).filter(k => Object.hasOwn(r, k)) : [];
    if (kinds.length !== 1 || !SHAPES[kinds[0]](r[kinds[0]])) fail('table');
    // The options of the identity rows' kinds. A row for one harness, and the env rows, are gone (PACT-258): an old
    // table holding either fails, as any unknown shape does.
    if (Object.hasOwn(r, 'harness') || Object.hasOwn(r, 'unless')) fail('table');
    if (Object.hasOwn(r, 'program') && (kinds[0] !== 'contains' || !ROW_PROGRAMS.includes(r.program))) fail('table');
    for (const flag of ['anyCase', 'wordEnd', 'flagCluster']) if (Object.hasOwn(r, flag) && (kinds[0] !== 'contains' || typeof r[flag] !== 'boolean')) fail('table');
    if (Object.hasOwn(r, 'mention') && (kinds[0] !== 'contains' || !MENTION_KINDS.includes(r.mention))) fail('table');
    if (r.flagCluster === true && !/^-[a-z]$/.test(r.contains.at(-1))) fail('table');
    // PACT-202: a row's why, fixed text the install wrote, shown after its id; one a wrapper can't print whole fails.
    if (Object.hasOwn(r, 'why') && !(typeof r.why === 'string' && r.why.length >= 1 && r.why.length <= WHY_MAX && !/\p{Cc}/u.test(r.why))) fail('table');
  }
  return rules;
}

/** The rule table's text as its rules alone; parseTableDoc gives the `identity` block too. */
export function parseTable(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    fail('table');
  }
  if (!isPlainObject(doc)) fail('table');
  return validateRules(doc.rules);
}

/** Strict rule-table document parser validating `rules` and optional `identity` block. */
export function parseTableDoc(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    fail('table');
  }
  if (!isPlainObject(doc) || !Object.hasOwn(doc, 'rules')) fail('table');
  if (!Object.keys(doc).every(k => k === 'rules' || k === 'identity')) fail('table');
  const rules = validateRules(doc.rules);
  let identity = null;
  if (Object.hasOwn(doc, 'identity')) {
    const id = doc.identity;
    // PACT-287: `providers` names each provider whose agent identity the install set up, each true.
    const withProviders = isPlainObject(id) && Object.hasOwn(id, 'providers');
    if (!sameKeys(id, ['enabled', 'posterOn', ...(withProviders ? ['providers'] : [])]) || id.enabled !== true || typeof id.posterOn !== 'boolean') fail('table');
    if (withProviders && !(isPlainObject(id.providers) && Object.keys(id.providers).length > 0 && Object.entries(id.providers).every(([k, x]) => PROVIDERS.includes(k) && x === true))) fail('table');
    identity = { enabled: true, posterOn: id.posterOn, ...(withProviders ? { providers: { ...id.providers } } : {}) };
  }
  return { rules, identity };
}

/** The first rule `met` accepts, as { decision, id }, or null. A deny anywhere beats an ask. */
function firstMet(rules, met) {
  for (const decision of ['deny', 'ask']) {
    const rule = rules.find(r => r.decision === decision && met(r));
    if (rule) return { decision, id: rule.id };
  }
  return null;
}

/**
 * The rule a command meets, or null. The hook doesn't say which shell runs the
 * command, so it is read both as Bash and as PowerShell, and a match in either
 * counts. A deny anywhere beats an ask.
 */
export function judge(command, allRules) {
  // The identity rows that read a command's program or its variables, and the `anyCase` rows, are answerCall's alone.
  const rules = allRules.filter(r => !r.gitConfig && !r.envSet && !r.program && !r.anyCase);
  if (rules.length === 0) return null;
  const denyRulesByWord = new Map();
  const askRulesByWord = new Map();
  const denyContains = [];
  const askContains = [];
  for (let ri = 0; ri < rules.length; ri++) {
    const r = rules[ri];
    if (r.words) {
      const map = r.decision === 'deny' ? denyRulesByWord : askRulesByWord;
      let list = map.get(r.words[0]);
      if (!list) {
        list = [];
        map.set(r.words[0], list);
      }
      list.push({ ri, r });
    } else {
      (r.decision === 'deny' ? denyContains : askContains).push({ ri, r });
    }
  }
  let bestDenyIdx = Infinity;
  let bestAskIdx = Infinity;
  for (const bash of [true, false]) {
    const { segments } = tokenizeMode(command, bash);
    for (let si = 0; si < segments.length; si++) {
      const tokens = segments[si].tokens;
      const at = programAt(tokens);
      const prog = at < tokens.length ? programName(tokens[at]) : '';
      if (prog) {
        const dList = denyRulesByWord.get(prog);
        if (dList) {
          for (const { ri, r } of dList) {
            if (ri < bestDenyIdx && wordsMatch(tokens, at, r.words)) bestDenyIdx = ri;
          }
        }
        if (bestDenyIdx === Infinity) {
          const aList = askRulesByWord.get(prog);
          if (aList) {
            for (const { ri, r } of aList) {
              if (ri < bestAskIdx && wordsMatch(tokens, at, r.words)) bestAskIdx = ri;
            }
          }
        }
      }
      if (denyContains.length > 0 || (bestDenyIdx === Infinity && askContains.length > 0)) {
        const segText = tokens.length === 1 ? tokens[0] : tokens.length === 2 ? `${tokens[0]} ${tokens[1]}` : tokens.join(' ');
        for (const { ri, r } of denyContains) {
          if (ri < bestDenyIdx && containsRowMet(r, segText, tokens, segments[si].rawTokens)) bestDenyIdx = ri;
        }
        if (bestDenyIdx === Infinity) {
          for (const { ri, r } of askContains) {
            if (ri < bestAskIdx && containsRowMet(r, segText, tokens, segments[si].rawTokens)) bestAskIdx = ri;
          }
        }
      }
    }
  }
  if (bestDenyIdx < Infinity) return { decision: 'deny', id: rules[bestDenyIdx].id };
  if (bestAskIdx < Infinity) return { decision: 'ask', id: rules[bestAskIdx].id };
  return null;
}

/** `judgeBy` on the text and the table beside this file, once the text is one the guard reads. */
function against(text, judgeBy, tableFile) {
  if (typeof text !== 'string') fail('call');
  if (text.length > COMMAND_MAX) fail('size');
  let table;
  try {
    table = readFileSync(tableFile, 'utf8');
  } catch {
    fail('table');
  }
  return judgeBy(text, parseTable(table));
}

const TABLE = new URL('./rules.json', import.meta.url);
/** The answer to one command: null, or { decision, id }. */
export const answer = (command, tableFile = TABLE) => against(command, judge, tableFile);

// ------------------------------------------------------------ bounded file reads

/** A file's bytes, at most `maxBytes`; null for one that is longer or can't be read. */
function readBoundedBytes(filePath, maxBytes) {
  let fd;
  try {
    fd = openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    while (total <= maxBytes) {
      const n = readSync(fd, buf, total, maxBytes + 1 - total, total);
      if (n === 0) break;
      total += n;
    }
    if (total > maxBytes) return null;
    return Buffer.from(buf.subarray(0, total));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // ignore close failure
      }
    }
  }
}

/** The pact folder the rule table sits in, as `<pact>/guard/rules.json`: where the install writes what the identity checks read. */
function pactDirOf(tableFile) {
  try {
    const tbl = tableFile instanceof URL ? fileURLToPath(tableFile) : String(tableFile);
    return dirname(dirname(tbl)).replaceAll('\\', '/');
  } catch {
    fail('table');
  }
}

// ------------------------------------------------------------ env & path helpers

const getEnvVar = (env, name, isWin) => {
  if (!env || typeof env !== 'object') return undefined;
  if (!isWin) return typeof env[name] === 'string' ? env[name] : undefined;
  const upper = name.toUpperCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() === upper && typeof v === 'string') return v;
  }
  return undefined;
};

const normComparePath = (p, isWin) => {
  const slashed = p.replaceAll('\\', '/');
  const normalized = posix.normalize(slashed);
  const trimmed = normalized.length > 1 && normalized.endsWith('/') && !/^[A-Za-z]:\/$/.test(normalized) ? normalized.slice(0, -1) : normalized;
  return isWin ? trimmed.toLowerCase() : trimmed;
};

// ------------------------------------------------------------ the answer

/** @typedef {{ decision: string, id: string, why?: string, reason?: string }} GuardAnswer */

/** A table row's answer: its decision and id, and its why when it has one (PACT-202). */
const rowAnswer = (decision, row) => (Object.hasOwn(row, 'why') ? { decision, id: row.id, why: row.why } : { decision, id: row.id });

const NODE_VALUE_FLAGS = new Set(['-r', '--require', '--import', '-C', '--conditions', '--loader', '--experimental-loader', '--env-file', '--env-file-if-exists', '--redirect-warnings', '--title', '--input-type']);
const NODE_INLINE_FLAGS = new Set(['-e', '--eval', '-p', '--print']);
/**
 * Lowercased basename of the script file a `node` invocation runs, skipping leading node flags.
 * @param {string[]} tokens
 * @param {number} at
 */
function nodeScriptBase(tokens, at) {
  for (let i = at + 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '--') return i + 1 < tokens.length ? tokens[i + 1].replaceAll('\\', '/').split('/').pop().toLowerCase() : '';
    if (NODE_INLINE_FLAGS.has(t)) return '';
    if (NODE_VALUE_FLAGS.has(t)) {
      i++;
      continue;
    }
    if (t.startsWith('-') && t !== '-') continue;
    return t.replaceAll('\\', '/').split('/').pop().toLowerCase();
  }
  return '';
}
/**
 * One segment of a call: its program at `at`, and whether it opens with Antigravity's git form.
 * @typedef {{ tokens: string[], at: number, prog: string, include: boolean }} Segment
 */
/**
 * For each taught command, whether a segment runs it. Antigravity's single-command allow rules reject compound
 * operators, so a taught command in a compound call is denied with a NEXT: nudge (PACT-246, PACT-369).
 * @type {Readonly<Record<import('./github-commands.mjs').TaughtId, (seg: Segment) => boolean>>}
 */
const RUNS_TAUGHT = Object.freeze({
  poster: ({ tokens, at, prog }) => prog === 'node' && nodeScriptBase(tokens, at) === POSTER_SCRIPT,
  gh: ({ tokens, at, prog }) => prog === 'gh' && isGhForm(wordsAfter(tokens, at), programName),
  git: ({ tokens, at, include }) => include && GIT_NETWORK.includes(tokens[gitSubAt(tokens, at)] ?? ''),
});
const TAUGHT_NAMES = `${TAUGHT.slice(0, -1).map(c => c.name).join(', ')}, or ${TAUGHT.at(-1)?.name}`;
const CHAINED_TOOL_REASON = `The pact's guard blocks a chained ${TAUGHT_NAMES} call in Antigravity so each command matches single-command allow rules without prompting. NEXT: run each call as its own unchained command (no ;, &&, ||, |, &, subshell, or newline); for ${POSTER_SCRIPT}, pass the full scratch path directly to --post <file> with no cd or Set-Location.`;

/**
 * Evaluate one hook call against the rule table and, while agent-identity is on, the identity checks (PACT-287
 * S3.D11). A table deny answers first; then the state check, for a provider the install set up; then the checks that
 * read the command: gh-app-auth's allow-list, the token's reach, and in Antigravity the forms gh and git run as; then
 * Antigravity's chained poster, gh app-auth exec, and git fetch/pull/push calls; then the table's ask.
 * `cwd` is the call's folder, which Codex's state check reads project config files from.
 * @param {{ command?: string, provider?: string, env?: NodeJS.ProcessEnv, tableFile?: URL | string, platform?: NodeJS.Platform, shell?: string, cwd?: string }} [call]
 * @returns {GuardAnswer | null}
 */
export function answerCall({ command, provider, env = process.env, tableFile = TABLE, platform = process.platform, shell, cwd } = {}) {
  if (typeof command !== 'string' || !PROVIDERS.includes(provider)) fail('call');
  if (cwd !== undefined && typeof cwd !== 'string') fail('call');
  if (shell !== undefined && !SHELLS.includes(shell)) fail('call');
  if (command.length > COMMAND_MAX) fail('size');

  let tableText;
  try {
    tableText = readFileSync(tableFile, 'utf8');
  } catch {
    fail('table');
  }
  const doc = parseTableDoc(tableText);
  const rows = doc.rules;
  const isWin = platform === 'win32';
  const identityOn = Boolean(doc.identity?.enabled);
  const pactDir = identityOn ? pactDirOf(tableFile) : null;
  const setUp = identityOn && doc.identity.providers?.[provider] === true;
  const agGitconfig = setUp && provider === 'antigravity' ? `${pactDir}/gh-app-antigravity.gitconfig` : null;

  const bashMode = tokenizeMode(command, true);
  const psMode = tokenizeMode(command, false);
  const agModes = shell === 'powershell' ? [psMode] : shell === 'bash' ? [bashMode] : [bashMode, psMode];

  const denyRulesByWord = new Map();
  const askRulesByWord = new Map();
  const denyContains = [];
  const askContains = [];
  const gitConfigRows = [];
  const envSetRows = [];
  for (let ri = 0; ri < rows.length; ri++) {
    const r = rows[ri];
    if (r.gitConfig) gitConfigRows.push({ ri, r });
    else if (r.envSet) envSetRows.push({ ri, r });
    else if (r.words) {
      const map = r.decision === 'deny' ? denyRulesByWord : askRulesByWord;
      let list = map.get(r.words[0]);
      if (!list) {
        list = [];
        map.set(r.words[0], list);
      }
      list.push({ ri, r });
    } else {
      (r.decision === 'deny' ? denyContains : askContains).push({ ri, r });
    }
  }

  let bestDenyIdx = Infinity;
  let bestAskIdx = Infinity;
  /** @type {GuardAnswer | null} */
  let identityDeny = null;
  let sawChainedTool = false;
  const byCall = envSetRows.length > 0 ? namesSetByCall(command) : [];
  for (const { ri, r } of envSetRows) if (r.decision === 'deny' && byCall.some(n => envSetMet(r.envSet, n))) bestDenyIdx = Math.min(bestDenyIdx, ri);

  /**
   * The table's rows on one segment's tokens, the program at `at`; `skip` tokens after git are Antigravity's form.
   * `raws` are the words as written; without them the rows with a `mention` are passed over, the whole segment having been read.
   * `whole` says the segment holds all of the command's words.
   * @param {string[]} tokens @param {number} at @param {string} prog @param {number} skip @param {string[]} [raws] @param {boolean} [whole]
   */
  const tableOn = (tokens, at, prog, skip, raws, whole = false) => {
    if (prog) {
      const dList = denyRulesByWord.get(prog);
      if (dList) for (const { ri, r } of dList) if (ri < bestDenyIdx && wordsMatch(tokens, at, r.words)) bestDenyIdx = ri;
      if (bestDenyIdx === Infinity) {
        const aList = askRulesByWord.get(prog);
        if (aList) for (const { ri, r } of aList) if (ri < bestAskIdx && wordsMatch(tokens, at, r.words)) bestAskIdx = ri;
      }
    }
    if (denyContains.length > 0 || (bestDenyIdx === Infinity && askContains.length > 0)) {
      const segText = tokens.length === 1 ? tokens[0] : tokens.length === 2 ? `${tokens[0]} ${tokens[1]}` : tokens.join(' ');
      let lowered;
      const textOf = r => (r.anyCase ? (lowered ??= anyCaseText(segText)) : segText);
      const met = r => (r.program ? programRowMet(r, tokens, at, prog) : r.mention && !raws ? false : containsRowMet(r, textOf(r), tokens, raws));
      for (const { ri, r } of denyContains) if (ri < bestDenyIdx && met(r)) bestDenyIdx = ri;
      if (bestDenyIdx === Infinity) for (const { ri, r } of askContains) if (ri < bestAskIdx && met(r)) bestAskIdx = ri;
    }
    for (const { ri, r } of gitConfigRows) if (ri < bestDenyIdx && gitConfigRowMet(r, tokens, at, skip, whole)) bestDenyIdx = ri;
    if (envSetRows.length > 0) {
      const names = namesSet(tokens, at, prog);
      for (const { ri, r } of envSetRows) if (ri < bestDenyIdx && names.some(n => envSetMet(r.envSet, n))) bestDenyIdx = ri;
    }
  };

  for (const modeInfo of [bashMode, psMode]) {
    const agMode = agModes.includes(modeInfo);
    for (const seg of modeInfo.segments) {
      const tokens = seg.tokens;
      const at = programAt(tokens);
      const prog = at < tokens.length ? programName(tokens[at]) : '';
      const include = agGitconfig !== null && prog === 'git' && startsWithIncludeForm(tokens, at, agGitconfig, isWin, modeInfo === bashMode && shell === 'powershell');
      if (provider === 'antigravity' && agMode && TAUGHT.some(c => RUNS_TAUGHT[c.id]({ tokens, at, prog, include }))) sawChainedTool = true;
      tableOn(tokens, at, prog, include ? 2 : 0, seg.rawTokens, WHOLE_ENDS.has(seg.end));
      // Past a wrapper or shell the guard doesn't read, the first git, gh or gh-app-auth word gets the git config and
      // variable rows and the identity checks as if it ran there.
      const inner = UNREAD_WRAPPERS.has(prog) || SHELL_PROGRAMS.has(prog) ? innerProgramAt(tokens, at) : -1;
      const innerProg = inner >= 0 ? programName(tokens[inner]) : '';
      if (inner >= 0) {
        for (const { ri, r } of gitConfigRows) if (ri < bestDenyIdx && gitConfigRowMet(r, tokens, inner, 0)) bestDenyIdx = ri;
        if (envSetRows.length > 0) {
          const names = namesSet(tokens, inner, innerProg);
          for (const { ri, r } of envSetRows) if (ri < bestDenyIdx && names.some(n => envSetMet(r.envSet, n))) bestDenyIdx = ri;
        }
      }
      if (!identityOn) continue;
      const args = at < tokens.length ? wordsAfter(tokens, at) : [];
      for (const [pAt, p, pArgs] of /** @type {[number, string, string[]][]} */ ([[at, prog, args], ...(inner >= 0 ? [[inner, innerProg, wordsAfter(tokens, inner)]] : [])])) {
        // gh-app-auth's own words: the allow-list, then the child gh, read by the table's rows and the allow-list
        // again; an exec whose child gh runs another exec is refused.
        let words = appAuthWords(p, pArgs);
        for (let depth = 0; words !== null; depth++) {
          const met = appAuthAnswer(words);
          if ('deny' in met) {
            identityDeny ??= met.deny;
            break;
          }
          if (met.child === null) break;
          if (depth > 0) {
            identityDeny ??= { decision: 'deny', id: 'identity-app-auth', reason: APP_AUTH_REASON };
            break;
          }
          tableOn(met.child, 0, 'gh', 0);
          words = appAuthWords('gh', wordsAfter(met.child, 0));
        }
        // The token's reach: git hands out no stored credential.
        if (gitCredentialAt(tokens, pAt, p)) identityDeny ??= { decision: 'deny', id: 'identity-token-reach', reason: GIT_CREDENTIAL_REASON };
        if (gitEscapeAt(tokens, pAt)) identityDeny ??= { decision: 'deny', id: 'identity-git-escape', reason: GIT_ESCAPE_REASON };
      }
      // Antigravity's row: gh and git reach GitHub only in their forms.
      if (agGitconfig !== null && agMode && identityDeny === null) {
        const text = tokens.join(' ');
        const hidden = UNREAD_WRAPPERS.has(prog) || SHELL_PROGRAMS.has(prog);
        if (prog === 'gh' ? !ghLocalOnly(args) && !isGhForm(args, programName) : hidden && GH_WORD_RE.test(anyCaseText(text))) identityDeny = { decision: 'deny', id: 'identity-antigravity-gh', reason: antigravityGhReason() };
        else if (prog === 'git' ? !gitLocalOnly(args) && !include : hidden && GIT_WORD_RE.test(gitWordText(text))) identityDeny = { decision: 'deny', id: 'identity-antigravity-git', reason: antigravityGitReason(agGitconfig) };
      }
    }
  }

  if (bestDenyIdx < Infinity) return rowAnswer('deny', rows[bestDenyIdx]);
  if (setUp) {
    let lost;
    try {
      lost = identityStateLost({ provider, pactDir, env, isWin, cwd });
    } catch (e) {
      // PACT-315 D4: Codex's config file can't be read without the parser, so the state counts as lost, never allowed.
      if (!(e instanceof TomlMissing)) throw e;
      return { decision: 'deny', id: 'identity-state', reason: stateReason(['config.toml'], provider, e.next) };
    }
    if (lost.length > 0) return { decision: 'deny', id: 'identity-state', reason: stateReason(lost, provider, provider === 'antigravity' && lost.join() === 'GH_APP_AUTH_CONFIG' ? INHERITED_NEXT : STATE_NEXT) };
  }
  if (identityDeny) return identityDeny;
  if (sawChainedTool && agModes.some(m => m.hasAnySeparator || m.hasRawNewline || m.hasEnclosingOrPipeOrBg || m.segments.length > 1)) {
    return { decision: 'deny', id: 'antigravity-chained-tool', reason: CHAINED_TOOL_REASON };
  }
  return bestAskIdx < Infinity ? rowAnswer('ask', rows[bestAskIdx]) : null;
}
