// The pact's shared guard (spec 0007 S8, spec 0009 S3). A harness's
// PreToolUse hook runs a thin wrapper beside this file before the calls it
// matches; the wrapper hands the call here, and this answers it against
// rules.json and (lazily on identity candidates) github.json. It reads them
// and plain-text git configs as data: it spawns nothing, writes nothing, sends
// nothing.
//
// Every failure is thrown as a GuardFailure with a code from the wrappers'
// closed list, so a wrapper can answer deny with fixed text. Nothing from the
// call, .git/config, github.json, or any error's own text is ever part of an
// answer's reason or failure message.

import { closeSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The longest command the guard reads; a longer one is refused, so a huge command can't outrun the hook's timeout. */
export const COMMAND_MAX = 1024 * 1024;
const PIN_MAX = 64 * 1024;
const GITCONFIG_MAX = 1024 * 1024;

// A word anywhere in a call's text that could point git away from the
// environment's gitconfig. Matched on the raw text, never parsed, so a harmless
// mention counts too. A `-c` counts when a dotted config key or a variable
// follows it, so `tail -c 200` doesn't.
const GIT_OVERRIDE_WORD_RE = /GIT_CONFIG|GIT_DIR|(?:HOME|USERPROFILE)\s*=|--config-env|git\s+config|askpass|credential/i;
const GIT_C_KEY_RE = /\s-c\s*["']?(?:\$|[A-Za-z][A-Za-z0-9-]*\.)/;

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
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const WIN_PATH_BAD = /["%!^&|<>$`\u2018\u2019\u201a\u201b\u201c\u201d\u201e\p{Cc}]/u;

// ------------------------------------------------------------ closed command & option tables

const GIT_WRITE_SUBCOMMANDS = Object.freeze(new Set(['commit', 'push', 'merge', 'cherry-pick', 'revert', 'rebase', 'tag', 'am']));
const GIT_BUILTIN_READ_SUBCOMMANDS = Object.freeze(new Set([
  'status', 'log', 'diff', 'show', 'ls-files', 'rev-parse', 'cat-file',
  'branch', 'remote', 'describe', 'shortlog', 'blame', 'grep', 'help', 'version',
  'for-each-ref', 'ls-remote', 'ls-tree', 'merge-base', 'name-rev', 'reflog',
  'show-ref', 'symbolic-ref', 'whatchanged', 'verify-commit', 'verify-tag',
  'check-ignore', 'check-attr', 'check-ref-format', 'count-objects', 'fsck', 'var',
]));
const GIT_GLOBAL_VALUE_OPTS = Object.freeze(new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix', '--exec-path', '--list-cmds', '--attr-source']));
const GIT_GLOBAL_NOARG_OPTS = Object.freeze(new Set([
  '-p', '--paginate', '-P', '--no-pager', '--bare', '--no-replace-objects',
  '--no-lazy-fetch', '--no-optional-locks', '--no-advice', '--literal-pathspecs',
  '--glob-pathspecs', '--noglob-pathspecs', '--icase-pathspecs', '--version',
  '-v', '--help', '-h', '--html-path', '--man-path', '--info-path', '--exec-path',
]));

const GIT_PUSH_VALUE_OPTS = Object.freeze(new Set(['-o', '--push-option', '--receive-pack', '--exec', '--repo']));
const GIT_PUSH_EQ_ONLY_OPTS = Object.freeze(new Set(['--force-with-lease', '--recurse-submodules', '--signed']));
const GIT_PUSH_NOARG_OPTS = Object.freeze(new Set([
  '-u', '--set-upstream', '-f', '--force', '--force-if-includes', '--no-force-if-includes',
  '--tags', '--all', '--mirror', '-d', '--delete', '-n', '--dry-run', '--atomic',
  '--no-verify', '-q', '--quiet', '-v', '--verbose', '--porcelain', '--no-signed',
  '-4', '--ipv4', '-6', '--ipv6', '--prune', '--thin', '--no-thin',
  '--follow-tags', '--no-follow-tags', '--progress', '--no-progress',
  '--no-recurse-submodules', '--no-force-with-lease',
]));

const GH_READ_ONLY_GROUPS = Object.freeze(new Set(['status', 'browse', 'search', 'completion', 'help', 'version']));
const GH_EXEMPT_GROUPS = Object.freeze(new Set(['run', 'workflow']));
const GH_READ_VERBS = Object.freeze({
  pr: Object.freeze(new Set(['list', 'view', 'status', 'diff', 'checks'])),
  issue: Object.freeze(new Set(['list', 'view', 'status'])),
  release: Object.freeze(new Set(['list', 'view', 'download', 'verify', 'verify-asset'])),
  repo: Object.freeze(new Set(['list', 'view', 'clone', 'gitignore', 'license', 'credits'])),
  label: Object.freeze(new Set(['list'])),
  gist: Object.freeze(new Set(['list', 'view', 'clone'])),
  secret: Object.freeze(new Set(['list'])),
  variable: Object.freeze(new Set(['list', 'get'])),
  cache: Object.freeze(new Set(['list'])),
  ruleset: Object.freeze(new Set(['list', 'view', 'check'])),
  project: Object.freeze(new Set(['list', 'view', 'field-list', 'item-list'])),
  org: Object.freeze(new Set(['list'])),
  attestation: Object.freeze(new Set(['verify', 'download', 'inspect', 'trusted-root'])),
  auth: Object.freeze(new Set(['status'])),
  stack: Object.freeze(new Set(['view'])),
});
const GH_FREE_TEXT_WRITES = Object.freeze({
  pr: Object.freeze(new Set(['create', 'comment', 'edit', 'review'])),
  issue: Object.freeze(new Set(['create', 'comment', 'edit'])),
});
const GH_GLOBAL_VALUE_FLAGS = Object.freeze(new Set(['-R', '--repo', '--hostname']));
const GH_REPO_POSITIONAL_EXEMPT_VERBS = Object.freeze(new Set(['delete', 'archive', 'unarchive', 'edit', 'sync', 'set-default']));
const GH_URL_EXEMPT_GROUPS = Object.freeze(new Set(['pr', 'issue', 'release', 'run', 'workflow', 'cache']));
const GH_API_VALUE_FLAGS = Object.freeze(new Set(['-X', '--method', '-H', '--header', '-q', '--jq', '-t', '--template', '--hostname', '--cache', '--preview', '-f', '--raw-field', '-F', '--field', '--input']));
const GH_API_WRITE_FLAGS = Object.freeze(new Set(['-f', '--raw-field', '-F', '--field', '--input']));
const GH_API_NOARG_FLAGS = Object.freeze(new Set(['-p', '--paginate', '--slurp', '-i', '--include', '--silent', '--verbose', '--help', '-h']));

const CONTROL_KEYWORDS = Object.freeze(new Set(['if', 'then', 'elif', 'else', 'fi', 'for', 'while', 'until', 'select', 'do', 'done', 'case', 'esac', 'function', 'coproc']));
const CONTROL_OPENERS = Object.freeze(new Set(['then', 'elif', 'else', 'do']));
const CD_PROGRAMS = Object.freeze(new Set(['cd', 'pushd', 'popd', 'set-location', 'push-location', 'pop-location', 'sl', 'chdir']));
const PS_ENV_ITEM_CMDS = Object.freeze(new Set([
  'remove-item', 'set-item', 'clear-item', 'new-item', 'rename-item', 'move-item', 'copy-item',
  'del', 'rm', 'ri', 'si', 'cli', 'ni', 'erase', 'ren', 'rni', 'mv', 'mi', 'move', 'cpi', 'cp', 'copy',
]));
const PS_VAR_CMDS = Object.freeze(new Set(['set-variable', 'remove-variable', 'clear-variable', 'sv', 'rv', 'clv']));
const GIT_CONFIG_OVERRIDE_KEY_RE = /^(?:credential|user|author|committer|include|includeif|http|url|remote|alias)(?:\.|$)|^core\.(?:askpass|sshcommand)$/i;
const GIT_SCOPE_OVERRIDE_KEY_RE = /^(?:remote|branch|url|include|includeif|alias)(?:\.|$)/i;
const GIT_ALIAS_KEY_RE = /^alias(?:\.|$)/i;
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
      segments.push({ tokens, rawTokens, tokenOffsets });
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
    for (const { word, strip } of heredocs) {
      while (i < n) {
        const eol = command.indexOf('\n', i);
        const line = command.slice(i, eol === -1 ? n : eol).replace(/\r$/, '');
        i = eol === -1 ? n : eol + 1;
        if ((strip ? line.replace(/^\t+/, '') : line) === word) break;
      }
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
      while (j < n) {
        const ch = command[j];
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
          heredocs.push({ word: delimiter, strip });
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
/** The index of the program a segment runs, past its wrappers; the segment's length when there is none. */
export function programAt(tokens) {
  let i = 0;
  for (;;) {
    const t = tokens[i];
    if (t === undefined) return tokens.length;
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

// ------------------------------------------------------------ the identity rows (PACT-186)

/** A segment's text as an `anyCase` row reads it: lower-cased, with `gh.exe` read as gh. */
const anyCaseText = text => text.toLowerCase().replaceAll('gh.exe', 'gh');

/** Whether a segment's text, read as anyCaseText does, holds `gh` as a word: a bare name, a path ending in /gh or \gh, or gh in a nested shell's string. */
const GH_WORD_RE = /(?<![a-z0-9_.-])gh(?![a-z0-9_.-])/;

const NAME_TEXT = '[A-Za-z_][A-Za-z0-9_]*';
// NAME= and NAME+=, export's included; a name standing alone, so XGH_TOKEN= and --path= are not one.
const ASSIGN_RE = new RegExp(`(?<![A-Za-z0-9_\\-./])(${NAME_TEXT})(\\+?=)`, 'g');
// $env:NAME = and ${env:NAME} =, spaces allowed.
const PS_ASSIGN_RE = new RegExp(`\\$(?:env:(${NAME_TEXT})|\\{env:(${NAME_TEXT})\\})\\s*(\\+?=)(?!=)`, 'gi');
// "NAME": the JSON form, as in --settings '{"env":{...}}'.
const JSON_KEY_RE = new RegExp(`"(${NAME_TEXT})"\\s*:`, 'g');
// An Env: drive operand, its name or wildcard after Env:, Env:\ or Env:/, or after the provider's own path,
// Environment:: or Microsoft.PowerShell.Core\Environment:: (PACT-187 N6).
const ENV_DRIVE_RE = /(?:^|[^A-Za-z0-9_])(?:env:|(?:microsoft\.powershell\.core\\)?environment::)[\\/]?([^\s;|&'"`]*)/gi;
// The same operand in any command's text, but not $env:NAME or ${env:NAME}, which are variables.
const ENV_OPERAND_RE = /(?:^|[^A-Za-z0-9_${])(?:env:|(?:microsoft\.powershell\.core\\)?environment::)[\\/]?([^\s;|&'"`]*)/gi;
// $env:NAME or ${env:NAME} followed by a comma: one target of a list assignment, whose value isn't read (PACT-187 N7).
const PS_LIST_TARGET_RE = new RegExp(`\\$(?:env:(${NAME_TEXT})|\\{env:(${NAME_TEXT})\\})\\s*,`, 'gi');
// [Environment]::SetEnvironmentVariable('NAME' or ("NAME", read on the call's whole text: the tokenizer splits at the parenthesis.
const SET_ENV_VAR_RE = new RegExp(`SetEnvironmentVariable\\s*\\(\\s*(['"])(${NAME_TEXT})\\1\\s*(?:,\\s*(?:(['"])([^'"]*)\\3|(\\$null)(?![A-Za-z0-9_])))?`, 'gi');
const PS_ENV_REMOVE_CMDS = new Set(['remove-item', 'del', 'rm', 'ri', 'erase', 'clear-item', 'cli']);
const START_PROCESS_CMDS = new Set(['start-process', 'saps', 'start']);
const ENV_UNLESS = new Set(['empty', 'prompt-off', 'pinned-gitconfig', 'keeps-path']);
const GIT_CONFIG_READ_FLAGS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l']);

/** An assignment's value from `at` in `text`: to the first unquoted space or separator, with its quotes taken out. */
function valueAt(text, at) {
  let v = '';
  let q = null;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === q) q = null;
      else v += c;
    } else if (c === '"' || c === "'") q = c;
    else if (/[\s;|&)]/.test(c)) break;
    else v += c;
  }
  return v;
}

/** A word of a segment's text with its quotes, and a separator after it, taken off. */
const bare = w => w.replace(/^['"(]+/, '').replace(/[;&|)'"]+$/, '');
const endsCommand = w => /[;&|]$/.test(w);
/** A glob over names, as an Env: operand holds one, compared in any letter case. */
function globRe(p) {
  let src = '';
  for (const c of p) src += c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${src}$`, 'i');
}

/**
 * env's options, the second reading (PACT-187 S3.1 to S3.3), whose hits are added to the first's. A word starting with
 * -- is matched, case-sensitively, by its part before any = as GNU env's prefixes: --u… unset, --i… ignore-environment
 * (a clear), --s… split-string, --c… chdir and --a… argv0. A cluster's letters are read left to right: i is a clear;
 * the first of u, a, C and S ends it, the rest of the word, or else the next word, being its operand; u's operand is an
 * unset and S is a clear, since -S splits a string into more options the rows never see. Every other letter is a flag.
 * @param {string[]} words @param {number} i the index of env's word
 * @param {(name: string, kind: string) => void} add
 */
function envOptionHits(words, i, add) {
  for (let k = i + 1; k < words.length; k++) {
    const o = bare(words[k]);
    const next = () => (k + 1 < words.length ? bare(words[++k]) : '');
    if (o === '-') add('*', 'clear');
    else if (o === '--') break;
    else if (o.startsWith('--')) {
      const eq = o.indexOf('=');
      const name = o.slice(2, eq === -1 ? undefined : eq);
      const prefixOf = (/** @type {string} */ full) => name.length > 0 && full.startsWith(name);
      if (prefixOf('unset')) {
        const operand = eq === -1 ? next() : o.slice(eq + 1);
        if (operand !== '') add(operand, 'unset');
      } else if (prefixOf('ignore-environment') || prefixOf('split-string')) add('*', 'clear');
      else if ((prefixOf('chdir') || prefixOf('argv0')) && eq === -1) next();
    } else if (o.startsWith('-') && o.length > 1) {
      for (let c = 1; c < o.length; c++) {
        const letter = o[c];
        if (letter === 'i') add('*', 'clear');
        else if ('uaCS'.includes(letter)) {
          const operand = c + 1 < o.length ? o.slice(c + 1) : next();
          if (letter === 'u' && operand !== '') add(operand, 'unset');
          else if (letter === 'S') add('*', 'clear');
          break;
        }
      }
    } else if (!o.includes('=')) break;
    if (endsCommand(words[k])) break;
  }
}

/**
 * The environment overrides a segment's text holds, as { name, glob, kind, op, value }. `kind` is set (an assignment),
 * unset, clear (the whole environment) or other (a shape whose value isn't read). Names are upper-cased.
 */
function envHits(text, segProg = '') {
  /** @type {{ name: string, glob: RegExp | null, kind: string, op: string, value: string }[]} */
  const hits = [];
  const add = (name, kind, op = '=', value = '') => hits.push({ name: name.toUpperCase(), glob: null, kind, op, value });
  for (const m of text.matchAll(ASSIGN_RE)) add(m[1], 'set', m[2], valueAt(text, m.index + m[0].length));
  for (const m of text.matchAll(PS_ASSIGN_RE)) {
    let at = m.index + m[0].length;
    while (text[at] === ' ' || text[at] === '\t') at++;
    const value = valueAt(text, at);
    if (m[3] === '=' && /^\$null$/i.test(value)) add(m[1] ?? m[2], 'unset');
    else add(m[1] ?? m[2], 'set', m[3], value);
  }
  for (const m of text.matchAll(PS_LIST_TARGET_RE)) add(m[1] ?? m[2], 'other');
  for (const m of text.matchAll(JSON_KEY_RE)) add(m[1], 'other');
  /** Each Env: drive operand `re` finds in `s`: a name, or a glob over names. @type {(s: string, re: RegExp, kind: string) => void} */
  const driveHits = (s, re, kind) => {
    for (const m of s.matchAll(re)) {
      const p = m[1].replace(/[\\/]+$/, '') || '*';
      if (/[*?[]/.test(p)) hits.push({ name: p.toUpperCase(), glob: globRe(p), kind, op: '=', value: '' });
      else if (new RegExp(`^${NAME_TEXT}$`).test(p)) add(p, kind);
    }
  };
  // N5 (PACT-187): only the segment's own program, as an item command, keeps the Env: operand scan to its operands.
  const itemCmd = PS_ENV_ITEM_CMDS.has(segProg);
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = bare(words[i]).toLowerCase();
    const prog = w.slice(Math.max(w.lastIndexOf('/'), w.lastIndexOf('\\')) + 1).replace(/\.exe$/, '');
    if (prog === 'unset' || prog === 'export' || prog === 'declare' || prog === 'typeset' || prog === 'local') {
      const ops = [];
      let unexport = prog === 'unset';
      for (let k = i + 1; k < words.length && !endsCommand(words[k - 1]); k++) {
        const o = bare(words[k]);
        if (prog === 'export' && /^-[A-Za-z]*n[A-Za-z]*$/.test(o)) unexport = true;
        // typeset is bash's other name for declare, and local takes declare's options.
        else if (prog !== 'export' && prog !== 'unset' && /^\+[A-Za-z]*x[A-Za-z]*$/.test(o)) unexport = true;
        else if (!/^[-+]/.test(o) && o !== '') {
          ops.push(o.split('=')[0]);
          // N4 (PACT-187): under local, declare or typeset, a name with no = is a new, empty variable that hides the
          // session's, so it reads as an unset. declare -p NAME is a misfire.
          if (prog !== 'export' && prog !== 'unset' && !o.includes('=') && new RegExp(`^${NAME_TEXT}$`).test(o)) add(o, 'unset');
        }
      }
      if (unexport) for (const o of ops) if (new RegExp(`^${NAME_TEXT}$`).test(o)) add(o, 'unset');
    } else if (w === '-psprovider' || w.startsWith('-psprovider:')) {
      // N6 (PACT-187): a drive on the Environment provider reaches every variable.
      const v = w === '-psprovider' ? bare(words[i + 1] ?? '').toLowerCase() : w.slice('-psprovider:'.length);
      if (/^(?:microsoft\.powershell\.core\\)?environment$/.test(v)) add('*', 'clear');
    } else if (prog === 'env') {
      envOptionHits(words, i, add);
      for (let k = i + 1; k < words.length; k++) {
        const o = bare(words[k]);
        if (o === '-' || o === '-i' || o === '--ignore-environment') add('*', 'clear');
        else if (o === '-u' || o === '--unset') {
          if (k + 1 < words.length) add(bare(words[++k]), 'unset');
        } else if (o.startsWith('--unset=')) add(o.slice('--unset='.length), 'unset');
        else if (o === '-C' || o === '--chdir' || o === '-S' || o === '--split-string') k++;
        else if (/^-[A-Za-z0-9_]+$/.test(o)) {
          // A cluster's flags end at its u, whose name may be glued on: -uGH_TOKEN, -iuGH_CONFIG_DIR.
          const u = o.indexOf('u');
          if (o.slice(1, u === -1 ? undefined : u).includes('i')) add('*', 'clear');
          if (u !== -1) {
            const rest = o.slice(u + 1);
            if (rest !== '') add(rest, 'unset');
            else if (k + 1 < words.length) add(bare(words[++k]), 'unset');
          }
        } else if (o === '--' || (!o.startsWith('-') && !o.includes('='))) break;
        if (endsCommand(words[k])) break;
      }
    } else if (prog === 'exec') {
      // A cluster's flags end at its a, whose name may be glued on: -a_name, -cla name.
      for (let k = i + 1; k < words.length && /^-[A-Za-z0-9_]+$/.test(bare(words[k])); k++) {
        const o = bare(words[k]);
        const a = o.indexOf('a');
        if (o.slice(1, a === -1 ? undefined : a).includes('c')) add('*', 'clear');
        if (a === o.length - 1) k++;
      }
    } else if (START_PROCESS_CMDS.has(prog)) {
      for (let k = i + 1; k < words.length && !endsCommand(words[k - 1]); k++) {
        const o = bare(words[k]).toLowerCase().split(':')[0];
        if (o.length > 1 && o.startsWith('-') && 'usenewenvironment'.startsWith(o.slice(1))) add('*', 'clear');
      }
    } else if (PS_ENV_ITEM_CMDS.has(prog)) {
      const kind = PS_ENV_REMOVE_CMDS.has(prog) ? 'unset' : 'other';
      for (let k = i + 1; k < words.length && !endsCommand(words[k - 1]); k++) driveHits(words[k], ENV_DRIVE_RE, kind);
    }
  }
  // An Env: operand of any other command (Get-ChildItem Env:X | Remove-Item, Set-Content Env:X) is read as other;
  // a misfire on a read such as Get-Item Env:GH_TOKEN is accepted. $env:NAME is a variable, never an operand.
  if (!itemCmd) driveHits(text, ENV_OPERAND_RE, 'other');
  return hits;
}

/** The overrides SetEnvironmentVariable makes in a call's whole text. */
function setEnvVarHits(command) {
  const hits = [];
  for (const m of command.matchAll(SET_ENV_VAR_RE)) {
    const name = m[2].toUpperCase();
    if (m[5]) hits.push({ name, glob: null, kind: 'unset', op: '=', value: '' });
    else if (m[3]) hits.push({ name, glob: null, kind: 'set', op: '=', value: m[4] });
    else hits.push({ name, glob: null, kind: 'other', op: '=', value: '' });
  }
  return hits;
}

/** Whether an `env` row's `unless` lets the override through. Every `unless` but keeps-path refuses `+=`. */
function envLetThrough(unless, hit, ctx) {
  if (unless === undefined || hit.kind === 'clear' || hit.kind === 'other') return false;
  if (hit.kind === 'unset') return unless === 'empty';
  if (unless === 'keeps-path') return hit.op === '+=' || /\$(?:\{PATH\}|(?:env:)?PATH(?![A-Za-z0-9_]))/i.test(hit.value);
  if (hit.op === '+=') return false;
  const v = hit.value;
  if (unless === 'empty') return v === '';
  if (unless === 'prompt-off') return v === '0';
  if (unless === 'pinned-gitconfig') {
    // PACT-187 S3.4: the call's raw spellings of GIT_CONFIG_GLOBAL must pass too, every one of them.
    if (ctx.rawGitconfigOk !== true) return false;
    if (v.split(/[\\/]/).includes('..')) return false;
    const file = `.pact[\\\\/]gh-app-${ctx.provider}\\.gitconfig`;
    if (new RegExp(`^(?:\\$HOME|~|\\$env:USERPROFILE)[\\\\/]${file}$`).test(v.replace(/^\$env:userprofile/i, '$env:USERPROFILE'))) return true;
    return Boolean(ctx.expectedGitconfig) && !v.includes('$') && !v.startsWith('~') && normComparePath(v, ctx.isWin) === normComparePath(ctx.expectedGitconfig, ctx.isWin);
  }
  return false;
}

/**
 * A bash assignment's raw value from `at`: to the first space or separator outside quotes, with its quotes and
 * escapes kept.
 * @param {string} text @param {number} at
 */
function rawBashValueAt(text, at) {
  let q = null;
  let i = at;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q === "'") {
      if (c === "'") q = null;
    } else if (q === '"') {
      if (c === '\\') i++;
      else if (c === '"') q = null;
    } else if (c === '\\') i++;
    else if (c === '"' || c === "'") q = c;
    else if (/[\s;|&)]/.test(c)) break;
  }
  return text.slice(at, Math.min(i, text.length));
}

/**
 * A PowerShell assignment's raw right-hand side from `at`: to the statement's end, trimmed. Outside quotes that is a ;
 * or a newline not followed by a | after any whitespace, blank lines or comment lines (PowerShell 7 goes on with a line
 * that starts with |; reading on too far only lengthens the value, which then fails). A | doesn't
 * end it, since the right-hand side is a whole pipeline (PACT-187 T1).
 * @param {string} text @param {number} at
 */
function rawPsRhsAt(text, at) {
  let q = null;
  let i = at;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q === "'") {
      if (c === "'" && text[i + 1] === "'") i++;
      else if (c === "'") q = null;
    } else if (q === '"') {
      if (c === '`') i++;
      else if (c === '"') q = null;
    } else if (c === '`') i++;
    else if (c === '"' || c === "'") q = c;
    else if (c === ';') break;
    else if (c === '\n') {
      PS_PIPE_CONTINUES_RE.lastIndex = i + 1;
      if (!PS_PIPE_CONTINUES_RE.test(text)) break;
      i = PS_PIPE_CONTINUES_RE.lastIndex - 1; // on to the |, so no line is scanned twice
    }
  }
  return text.slice(at, Math.min(i, text.length)).trim();
}
// Lines that are blank or hold only a comment, each ended by a newline, then a |: one way to match, so linear time.
const PS_PIPE_CONTINUES_RE = /(?:[^\S\n]*(?:#[^\n]*)?\n)*[^\S\n]*\|/y;

/**
 * The raw spellings of GIT_CONFIG_GLOBAL assignments in a segment's raw text (PACT-187 S3.4), in order: NAME=value as a
 * word, and $env:NAME = value to the statement's end. A `$null` right-hand side is an unset, not a spelling.
 * @param {string} raw @returns {{ value: string, startsWord: boolean }[]}
 */
function rawGitconfigSpellings(raw) {
  const found = [];
  for (const m of raw.matchAll(ASSIGN_RE)) {
    if (m[1].toUpperCase() !== 'GIT_CONFIG_GLOBAL' || m[2] !== '=') continue;
    found.push({ index: m.index, value: rawBashValueAt(raw, m.index + m[0].length), startsWord: m.index === 0 || /[\s;&|(]/.test(raw[m.index - 1]) });
  }
  for (const m of raw.matchAll(PS_ASSIGN_RE)) {
    if ((m[1] ?? m[2]).toUpperCase() !== 'GIT_CONFIG_GLOBAL' || m[3] !== '=') continue;
    const value = rawPsRhsAt(raw, m.index + m[0].length);
    if (!/^\$null$/i.test(value)) found.push({ index: m.index, value, startsWord: false });
  }
  return found.sort((a, b) => a.index - b.index).map(({ value, startsWord }) => ({ value, startsWord }));
}

/**
 * Whether one raw spelling of GIT_CONFIG_GLOBAL is one the guard lets through (PACT-187 S3.4, S3.5): the recorded
 * path written out in any shell; in bash, $HOME/…, "$HOME/…", "$HOME"/… or, starting its word, ~/…; in PowerShell,
 * "$env:USERPROFILE/…" or "$HOME/…". A spelling by a variable needs no override of HOME or USERPROFILE in the call and
 * the hook's own variable at the pin's home.
 * @param {string} raw @param {boolean} startsWord
 * @param {{ shell?: string, provider: string, expectedGitconfig: string | null, isWin: boolean, homeTainted: boolean, hookHomeOk: boolean, hookProfileOk: boolean }} ctx
 */
function rawGitconfigPasses(raw, startsWord, ctx) {
  if (!ctx.expectedGitconfig) return false;
  const ps = ctx.shell === 'powershell';
  let inner = null;
  if (raw.length >= 2 && raw[0] === "'" && raw.endsWith("'")) {
    inner = raw.slice(1, -1);
    if (ps) inner = inner.replaceAll("''", "'");
    else if (inner.includes("'")) inner = null;
  } else if (raw.length >= 2 && raw[0] === '"' && raw.endsWith('"')) {
    inner = raw.slice(1, -1);
    if (!ps) inner = inner.replace(/\\([\\"])/g, '$1');
  } else if (!/['"]/.test(raw)) inner = raw;
  if (inner !== null && !/[$`]/.test(inner) && !inner.startsWith('~') && normComparePath(inner, ctx.isWin) === normComparePath(ctx.expectedGitconfig, ctx.isWin)) return true;
  if (ctx.homeTainted) return false;
  const file = `[\\\\/]\\.pact[\\\\/]gh-app-${ctx.provider}\\.gitconfig`;
  if (ctx.shell === 'bash') {
    if ([`^\\$HOME${file}$`, `^"\\$HOME${file}"$`, `^"\\$HOME"${file}$`].some(re => new RegExp(re).test(raw))) return ctx.hookHomeOk;
    if (startsWord && new RegExp(`^~${file}$`).test(raw)) return ctx.hookHomeOk;
  } else if (ps) {
    if (new RegExp(`^"\\$env:USERPROFILE${file}"$`, 'i').test(raw)) return ctx.hookProfileOk;
    if (new RegExp(`^"\\$HOME${file}"$`, 'i').test(raw)) return ctx.hookHomeOk;
  }
  return false;
}

/** Whether an `env` row meets one of the overrides. */
function envRowMet(row, hits, ctx) {
  const all = row.env.includes('*');
  for (const h of hits) {
    const named = all
      ? h.kind === 'clear'
      : h.kind !== 'clear' && (h.glob ? row.env.some(n => h.glob.test(n)) : row.env.includes(h.name));
    if (named && !envLetThrough(row.unless, h, ctx)) return true;
  }
  return false;
}

/** Whether a `gitConfig` row meets the segment: git's `-c <key>=` among its global options, or a `git config` write on a key. */
function gitConfigRowMet(row, tokens, at) {
  if (at >= tokens.length || programName(tokens[at]) !== 'git') return false;
  const keyed = key => {
    const k = key.split('=')[0].toLowerCase();
    return row.gitConfig.some(p => k.startsWith(p));
  };
  let i = at + 1;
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
  if (tokens[i] !== 'config') return false;
  const args = tokens.slice(i + 1);
  const firstWord = args.find(a => !a.startsWith('-'));
  if (args.some(a => GIT_CONFIG_READ_FLAGS.has(a)) || firstWord === 'get' || firstWord === 'list') return false;
  return args.some(a => !a.startsWith('-') && keyed(a));
}

// ------------------------------------------------------------ the identity checks (PACT-187 T4b S3)

/**
 * The checks an `identityCheck` row names (PACT-187 T4b S3): H1 gitconfig-quoted, H2 gitconfig-home, H3 env-literal,
 * H4 key-form, H5 git-dir, H6 askpass, S3.7 git-config-literal. Each only refuses more, and each grammar names the
 * forms that pass; anything else is refused. Each reason is fixed text naming a key or a rule, never a value.
 */
const IDENTITY_CHECKS = Object.freeze(new Set(['gitconfig-quoted', 'gitconfig-home', 'env-literal', 'key-form', 'git-dir', 'askpass', 'git-config-literal']));

/** The keys H4 guards (S3.4): the identity rows' keys but PATH, and S3.5's GIT_DIR and GIT_COMMON_DIR. */
const KEY_FORM_NAMES = Object.freeze([
  'GH_CONFIG_DIR', 'PACT_GH_SHIM', 'PACT_GH_PROVIDER', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_HOST',
  'GIT_CONFIG_SYSTEM', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_SSH_COMMAND', 'GIT_SSH',
  'GIT_TERMINAL_PROMPT', 'GIT_CONFIG_GLOBAL', 'GIT_DIR', 'GIT_COMMON_DIR',
]);
/** A guarded key's name as a whole word, in any letter case; GIT_CONFIG_KEY_<n> and GIT_CONFIG_VALUE_<n> too. */
const KEY_NAME_RE = new RegExp(`(?<![A-Za-z0-9_])(?:${KEY_FORM_NAMES.join('|')}|GIT_CONFIG_(?:KEY|VALUE)_[0-9]+)(?![A-Za-z0-9_])`, 'gi');
/**
 * H3's triggers (S3.3), in any letter case: [Environment]:: and [System.Environment]::, the provider's Environment::,
 * ${env:, and Env: not preceded by $ (a $env:NAME read or assignment is H4's and H1's).
 */
const ENV_TRIGGER_RE = /\[\s*(?:System\.)?Environment\s*\]::|Environment::|\$\{env:|(?<!\$)(?<!\$\{)env:/gi;
const ENV_LITERAL_NAME = '[A-Za-z_][A-Za-z0-9_]*';
const ENV_SCOPE = "\\s*,\\s*'(?:Process|User|Machine)'";
// The method forms that may follow [Environment]:: or [System.Environment]:: (S3.3), read from the trigger's end.
const ENV_METHOD_RE = new RegExp(`^(?:SetEnvironmentVariable\\(\\s*'${ENV_LITERAL_NAME}'\\s*,\\s*(?:'[^']*'|\\$null)(?:${ENV_SCOPE})?\\s*\\)|GetEnvironmentVariable\\(\\s*'${ENV_LITERAL_NAME}'(?:${ENV_SCOPE})?\\s*\\))`, 'i');
// Env:<NAME>, Env:\<NAME> or Env:/<NAME>, then whitespace, ;, |, ) or the call's end (S3.3).
const ENV_DRIVE_FORM_RE = new RegExp(`^env:[\\\\/]?${ENV_LITERAL_NAME}(?:[\\s;|)]|$)`, 'i');
const ENV_BRACED_FORM_RE = new RegExp(`^\\$\\{env:${ENV_LITERAL_NAME}\\}`, 'i');
// What may not follow a run of closing brackets after $env:NAME (S3.4): an assignment, or ++ or --.
const PS_ASSIGN_AFTER_RE = /^(?:=(?!=)|\+=|-=|\*=|\/=|%=|\?\?=|\+\+|--)/;
const PS_READ_OP_RE = /^-(?:eq|ne|like|notlike|match|and|or)(?![A-Za-z0-9_])/;

/** Whether the text from `j`, after a $env:NAME, makes it a read (S3.4): a listed end, a listed operator, or a closing run no assignment follows. */
function psReadFollows(s, j) {
  let k = j;
  while (s[k] === ' ' || s[k] === '\t') k++;
  if (k >= s.length) return true;
  const c = s[k];
  // A newline ends a statement, as ; does.
  if (c === ';' || c === '|' || c === ',' || c === '"' || c === '\n' || c === '\r') return true;
  if (c === ')' || c === ']' || c === '}') {
    let m = k;
    while (s[m] === ')' || s[m] === ']' || s[m] === '}') m++;
    while (s[m] === ' ' || s[m] === '\t') m++;
    return !PS_ASSIGN_AFTER_RE.test(s.slice(m, m + 3));
  }
  return PS_READ_OP_RE.test(s.slice(k, k + 9));
}

/** Whether a guarded key's name at `i`, `len` long, in the call's raw text is in one of H4's listed forms (S3.4). */
function keyFormOk(s, i, len) {
  const end = i + len;
  const before = s.slice(Math.max(0, i - 64), i);
  // Bash reads: $NAME, ${NAME}, ${NAME:+set}.
  if (before.endsWith('${')) return s[end] === '}' || s.startsWith(':+set}', end);
  if (before.endsWith('$')) return true;
  // PowerShell: ${env:NAME}, a read or an assignment the rows judge.
  if (/\$\{env:$/i.test(before)) return s[end] === '}' && (psReadFollows(s, end + 1) || /^\s*\+?=(?!=)/.test(s.slice(end + 1, end + 64)));
  // PowerShell: $env:NAME, a read, or an assignment the rows judge ($env:NAME = and +=).
  if (/\$env:$/i.test(before)) return psReadFollows(s, end) || /^\s*\+?=(?!=)/.test(s.slice(end, end + 64));
  // S3.3's literal forms: Env:NAME, Env:\NAME, Env:/NAME, and the methods' quoted name.
  if (/(?<![$A-Za-z0-9_])env:[\\/]?$/i.test(before)) return true;
  if (/(?:Set|Get)EnvironmentVariable\(\s*'$/i.test(before)) return s[end] === "'";
  // Bash: NAME= and NAME+=, standing alone as ASSIGN_RE reads them.
  if (/^\+?=/.test(s.slice(end, end + 2)) && !/[A-Za-z0-9_\-./]$/.test(before)) return true;
  // env -u NAME, env --unset=NAME, unset NAME.
  if (/(?:^|[^A-Za-z0-9_-])-u\s*$/.test(before) || /(?:^|\s)--unset(?:=|\s+)$/.test(before)) return true;
  if (/(?:^|[\s;&|(])unset\s+(?:-[A-Za-z]+\s+)?(?:[A-Za-z_][A-Za-z0-9_]*\s+)*$/.test(before)) return true;
  return false;
}

/**
 * Whether the tokens hide a match of `re` the raw text doesn't show (S3's preamble, X1): a token holding one its raw
 * spelling doesn't, or a match anywhere in the tokens with no whole occurrence in the raw text. Matches compare in
 * upper case.
 * @param {string} command @param {any[]} modes @param {RegExp} re
 */
function hiddenMatch(command, modes, re) {
  const found = text => new Set([...text.matchAll(re)].map(m => m[0].toUpperCase()));
  const raw = found(command);
  for (const m of modes) {
    for (const seg of m.segments) {
      for (let i = 0; i < seg.tokens.length; i++) {
        const tok = seg.tokens[i];
        if (!re.test(tok)) continue;
        re.lastIndex = 0;
        const inRaw = found(seg.rawTokens[i] ?? tok);
        for (const name of found(tok)) if (!inRaw.has(name) || !raw.has(name)) return true;
      }
    }
  }
  return false;
}

/** H4 (S3.4): each guarded key's name is in a listed form, and none is hidden from the raw text. */
function keyFormsOk(command, modes) {
  for (const m of command.matchAll(KEY_NAME_RE)) if (!keyFormOk(command, m.index, m[0].length)) return false;
  return !hiddenMatch(command, modes, KEY_NAME_RE);
}

/** Whether a call holds `git` or `gh` as a word, in its raw text or either reading's tokens (S3.3's scope). */
function holdsGitOrGh(command, modes) {
  const texts = [command, ...modes.flatMap(m => m.segments.map(s => s.tokens.join(' ')))];
  return texts.some(t => GIT_WORD_RE.test(gitWordText(t)) || GH_WORD_RE.test(anyCaseText(t)));
}

/** H3 (S3.3): near git or gh, each environment trigger takes one of the exact literal forms, and none is hidden. */
function envLiteralsOk(command, modes) {
  if (!holdsGitOrGh(command, modes)) return true;
  for (const m of command.matchAll(ENV_TRIGGER_RE)) {
    const t = m[0].toLowerCase();
    const rest = command.slice(m.index);
    if (t.startsWith('[')) {
      if (!ENV_METHOD_RE.test(command.slice(m.index + m[0].length, m.index + m[0].length + 256))) return false;
    } else if (t === '${env:') {
      if (!ENV_BRACED_FORM_RE.test(rest.slice(0, 256))) return false;
    } else if (t === 'env:') {
      if (!ENV_DRIVE_FORM_RE.test(rest.slice(0, 256))) return false;
    } else return false; // Environment::, the provider's path, has no listed form.
  }
  return !hiddenMatch(command, modes, ENV_TRIGGER_RE);
}

/** A PowerShell assignment's right-hand side H1 lets through (S3.1): one quoted string, or the pinned file by $HOME or $env:USERPROFILE in double quotes. */
function gitconfigQuoted(value, provider) {
  if (/^'(?:[^']|'')*'$/.test(value) || /^"[^"`$]*"$/.test(value)) return true;
  return new RegExp(`^"\\$(?:HOME|env:USERPROFILE)[\\\\/]\\.pact[\\\\/]gh-app-${provider}\\.gitconfig"$`, 'i').test(value);
}

/** H1 (S3.1): every PowerShell assignment of GIT_CONFIG_GLOBAL, in either spelling, is quoted. */
function gitconfigAssignsQuoted(command, provider) {
  for (const m of command.matchAll(PS_ASSIGN_RE)) {
    if ((m[1] ?? m[2]).toUpperCase() !== 'GIT_CONFIG_GLOBAL') continue;
    if (m[3] !== '=' || !gitconfigQuoted(rawPsRhsAt(command, m.index + m[0].length), provider)) return false;
  }
  return true;
}

/**
 * H2 (S3.2): a GIT_CONFIG_GLOBAL assignment past the call's first statement (the text before its first ;, newline,
 * && , || or |) passes only as the recorded path written out.
 * @param {string} command @param {Parameters<typeof rawGitconfigPasses>[2]} ctx rawGitconfigPasses's context
 */
function gitconfigHomeFirst(command, ctx) {
  const ends = [';', '\n', '\r', '&&', '|'].map(sep => command.indexOf(sep)).filter(n => n !== -1);
  const first = ends.length > 0 ? Math.min(...ends) : command.length;
  const literal = { ...ctx, homeTainted: true };
  for (const m of command.matchAll(ASSIGN_RE)) {
    if (m.index < first || m[1].toUpperCase() !== 'GIT_CONFIG_GLOBAL') continue;
    const startsWord = m.index === 0 || /[\s;&|(]/.test(command[m.index - 1]);
    if (!rawGitconfigPasses(rawBashValueAt(command, m.index + m[0].length), startsWord, literal)) return false;
  }
  for (const m of command.matchAll(PS_ASSIGN_RE)) {
    if (m.index < first || (m[1] ?? m[2]).toUpperCase() !== 'GIT_CONFIG_GLOBAL') continue;
    const value = rawPsRhsAt(command, m.index + m[0].length);
    if (!/^\$null$/i.test(value) && !rawGitconfigPasses(value, false, literal)) return false;
  }
  for (const m of command.matchAll(SET_ENV_VAR_RE)) {
    if (m.index < first || m[2].toUpperCase() !== 'GIT_CONFIG_GLOBAL' || !m[3]) continue;
    if (!rawGitconfigPasses(`${m[3]}${m[4]}${m[3]}`, false, literal)) return false;
  }
  return true;
}

/** S3.6's read list: git subcommands that reach no remote, with branch, tag and config limited to their listing forms. */
const GIT_READ_LIST = Object.freeze(new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'ls-tree', 'cat-file', 'blame', 'grep', 'describe', 'shortlog', 'reflog']));
const GIT_CONFIG_LIST_FLAGS = Object.freeze(new Set(['--get', '--get-all', '--list', '-l']));

/** Whether a git segment, from its program at `at`, is a read on S3.6's list, its program and subcommand literal words. */
function gitListedRead(seg, at) {
  const { tokens, rawTokens } = seg;
  if (rawTokens[at] !== tokens[at]) return false;
  let i = at + 1;
  for (;;) {
    const t = tokens[i];
    if (t === '-C' && i + 1 < tokens.length) i += 2;
    else if (t === '--no-pager') i++;
    else break;
  }
  const sub = tokens[i];
  if (sub === undefined || rawTokens[i] !== sub) return false;
  const args = tokens.slice(i + 1);
  if (GIT_READ_LIST.has(sub)) return true;
  if (sub === 'branch') return args.length === 0 || (args[0] === '--list' && args.slice(1).every(a => !a.startsWith('-')));
  if (sub === 'tag') return args.length === 0 || ((args[0] === '-l' || args[0] === '--list') && args.slice(1).every(a => !a.startsWith('-')));
  if (sub === 'config') return GIT_CONFIG_LIST_FLAGS.has(args[0]);
  return false;
}

/**
 * Whether every git call in the call's segments, read in both modes at programAt, is a listed read (S3.5, S3.6). A
 * wrapper with an unknown flag before a git word fails, as the parser's did.
 */
function gitCallsListed(modes) {
  for (const m of modes) {
    for (const seg of m.segments) {
      const at = programAt(seg.tokens);
      if (at >= seg.tokens.length) continue;
      if (programName(seg.tokens[at]) === 'git') {
        if (!gitListedRead(seg, at)) return false;
      } else if (inspectWrapperUnknown(seg.tokens, at)?.kind === 'git') return false;
    }
  }
  return true;
}

/** The overrides of GIT_DIR or GIT_COMMON_DIR the call's text makes (S3.5): set, or a shape whose value isn't read. */
function gitDirSet(modes, setHits) {
  const hits = [...modes.flatMap(m => m.segments.flatMap(s => s.envHits ?? [])), ...setHits];
  return hits.some(h => (h.kind === 'set' || h.kind === 'other') && ['GIT_DIR', 'GIT_COMMON_DIR'].some(n => (h.glob ? h.glob.test(n) : h.name === n)));
}

const GITCONFIG_READ_MAX = 1024 * 1024;
/**
 * A gitconfig file's text for H6: null when it doesn't exist, false when it exists and can't be read. A link is
 * followed (an owner's ~/.gitconfig is often a dotfiles link), but a target that isn't a regular file, such as a FIFO
 * whose open would block the hook past its timeout, counts as unreadable.
 */
function readGitconfigText(file) {
  try {
    if (!statSync(file).isFile()) return false;
  } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return null;
    return false;
  }
  const text = readBounded(file, GITCONFIG_READ_MAX);
  return text === null ? false : text;
}

/** Whether a gitconfig's text holds a literal askpass key: core.askpass anywhere, or askpass under [core] (S3.6). */
function holdsAskpass(text) {
  if (/core\.askpass/i.test(text)) return true;
  let core = false;
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*\[([^\]]*)\]/.exec(line);
    if (head) {
      core = /^\s*core\s*$/i.test(head[1]);
      if (core && /\]\s*askpass\b/i.test(line)) return true;
    } else if (core && /^\s*askpass\s*(?:=|$)/i.test(line)) return true;
  }
  return false;
}

/** The path values of a gitconfig's own [include] sections, unquoted as git reads them. */
function includePaths(text) {
  const paths = [];
  let inInclude = false;
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*\[([^\]]*)\]/.exec(line);
    if (head) inInclude = /^\s*include\s*$/i.test(head[1]);
    else if (inInclude) {
      const m = /^\s*path\s*=\s*(.*?)\s*$/i.exec(line);
      if (m) paths.push(m[1].startsWith('"') && m[1].endsWith('"') && m[1].length >= 2 ? m[1].slice(1, -1).replace(/\\(.)/g, '$1') : m[1]);
    }
  }
  return paths;
}

/**
 * What H6 finds of an askpass (S3.6), as the names its reason gives: GIT_ASKPASS or SSH_ASKPASS in the hook's
 * environment, core.askpass in the pinned gitconfig or a file its [include] names, or a file that exists and can't be
 * read. A missing include counts as none, as git skips it; an include inside an included file isn't followed.
 */
function askpassFound(env, isWin, pinnedGitconfig) {
  const found = ['GIT_ASKPASS', 'SSH_ASKPASS'].filter(k => {
    const v = getEnvVar(env, k, isWin);
    return v !== undefined && v !== '';
  });
  if (found.length > 0 || !pinnedGitconfig) return found;
  const pinned = readGitconfigText(pinnedGitconfig);
  if (pinned === false) return ['an unreadable gitconfig'];
  if (pinned === null) return found;
  if (holdsAskpass(pinned)) return ['core.askpass'];
  const home = getEnvVar(env, 'HOME', isWin) ?? getEnvVar(env, 'USERPROFILE', isWin);
  for (const p of includePaths(pinned)) {
    const file = p.startsWith('~/') ? (home ? `${home}/${p.slice(2)}` : null) : isAbsolute(p) ? p : `${dirname(pinnedGitconfig)}/${p}`;
    if (file === null) return ['an unreadable gitconfig'];
    const text = readGitconfigText(file);
    if (text === false) return ['an unreadable gitconfig'];
    if (text !== null && holdsAskpass(text)) return ['core.askpass'];
  }
  return found;
}

/** S3.7's literal key: a -c value or a git config key as written, with no $, backtick or quote in its key. */
function gitConfigKeyLiteral(raw) {
  const eq = raw.indexOf('=');
  const key = eq === -1 ? raw : raw.slice(0, eq);
  if (!/^[A-Za-z0-9]/.test(key) || /[$`'"]/.test(key)) return false;
  // ^[A-Za-z0-9][A-Za-z0-9.-]*(\.[^=$`'"]*)?: past the first character outside [A-Za-z0-9.-], a dot must come before it.
  const k = key.search(/[^A-Za-z0-9.-]/);
  return k === -1 || key.slice(1, k).includes('.');
}
const GIT_CONFIG_VALUE_OPTS = Object.freeze(new Set(['-f', '--file', '--blob', '--type', '--default', '--comment', '--value']));

/** S3.7: in every git segment of both modes, each -c value and each git config set's key word is literal, as written. */
function gitConfigKeysLiteral(modes) {
  for (const m of modes) {
    for (const seg of m.segments) {
      const { tokens, rawTokens } = seg;
      const at = programAt(tokens);
      if (at >= tokens.length || programName(tokens[at]) !== 'git') continue;
      const raw = k => rawTokens[k] ?? tokens[k];
      let i = at + 1;
      for (; i < tokens.length; i++) {
        const t = tokens[i];
        if (t === '-c') {
          if (!gitConfigKeyLiteral(raw(i + 1) ?? '')) return false;
          i++;
        } else if (t.startsWith('-c')) {
          if (!gitConfigKeyLiteral(raw(i).slice(2))) return false;
        } else if (GIT_GLOBAL_VALUE_OPTS.has(t)) i++;
        else if (!t.startsWith('-')) break;
      }
      if (tokens[i] !== 'config') continue;
      const args = tokens.slice(i + 1);
      const firstWord = args.find(a => !a.startsWith('-'));
      if (args.some(a => GIT_CONFIG_READ_FLAGS.has(a)) || firstWord === 'get' || firstWord === 'list') continue;
      let k = i + 1;
      const nextWord = () => {
        while (k < tokens.length && tokens[k].startsWith('-')) k += GIT_CONFIG_VALUE_OPTS.has(tokens[k]) ? 2 : 1;
        return k < tokens.length ? k : -1;
      };
      let w = nextWord();
      if (w !== -1 && ['set', 'unset', 'rename-section', 'remove-section'].includes(tokens[w])) {
        k = w + 1;
        w = nextWord();
      }
      if (w !== -1 && !gitConfigKeyLiteral(raw(w))) return false;
    }
  }
  return true;
}

/** The fixed reasons of the identity checks: a key or a rule, never a value, a path or the command. */
const CHECK_REASON = Object.freeze({
  'gitconfig-quoted': "The pact's guard blocks this command: a PowerShell assignment of GIT_CONFIG_GLOBAL must be one quoted string (an unquoted path runs as a command).",
  'gitconfig-home': "The pact's guard blocks this command: GIT_CONFIG_GLOBAL by $HOME, ~ or $env:USERPROFILE counts only in the call's first statement; later, write the recorded path out, or run the git call on its own.",
  'env-literal': "The pact's guard blocks this command: beside git or gh, the environment is reached only by a literal name, as SetEnvironmentVariable('NAME', 'value'), GetEnvironmentVariable('NAME'), Env:NAME or ${env:NAME}.",
  'key-form': "The pact's guard blocks this command: it names a key of the gh or git environment in a form the guard doesn't read (a read is $NAME, ${NAME} or $env:NAME; an assignment is NAME= or $env:NAME =). Leave those keys to the install.",
  'git-dir': "The pact's guard blocks this git call: the call sets GIT_DIR or GIT_COMMON_DIR, and with either set only a listed git read runs (status, log, diff, show and the like).",
  'git-config-literal': "The pact's guard blocks this git call: a git -c value or a git config key must be written out, with no $, backtick or quote in its key.",
});
const gitDirEnvReason = (/** @type {string[]} */ keys) => `The pact's guard blocks this git call: this session's environment holds ${keys.join(' and ')}, and with it set only a listed git read runs (status, log, diff, show and the like).`;
const askpassReason = (/** @type {string[]} */ found) => `The pact's guard blocks this git call: an askpass is set (${found.join(', ')}), so only a listed git read runs (status, log, diff, show and the like); an askpass is the owner's own credential.`;

/**
 * One identity check's answer, or null (PACT-187 T4b S3).
 * @param {string} kind
 * @param {{ command: string, modes: any[], setHits: any[], env: object, isWin: boolean, provider: string, pinnedGitconfig: string | null, rawCtx: Parameters<typeof rawGitconfigPasses>[2] }} cx
 * @returns {{ id: string, reason: string } | null}
 */
function identityCheckAnswer(kind, cx) {
  const { command, modes } = cx;
  switch (kind) {
    case 'gitconfig-quoted':
      return gitconfigAssignsQuoted(command, cx.provider) ? null : { id: 'identity-env-gitconfig-quoted', reason: CHECK_REASON[kind] };
    case 'gitconfig-home':
      return gitconfigHomeFirst(command, cx.rawCtx) ? null : { id: 'identity-env-gitconfig-home', reason: CHECK_REASON[kind] };
    case 'env-literal':
      return envLiteralsOk(command, modes) ? null : { id: 'identity-env-literal', reason: CHECK_REASON[kind] };
    case 'key-form':
      return keyFormsOk(command, modes) ? null : { id: 'identity-env-key-form', reason: CHECK_REASON[kind] };
    case 'git-dir': {
      const inText = gitDirSet(modes, cx.setHits);
      const inEnv = ['GIT_DIR', 'GIT_COMMON_DIR'].filter(k => {
        const v = getEnvVar(cx.env, k, cx.isWin);
        return v !== undefined && v !== '';
      });
      if ((!inText && inEnv.length === 0) || gitCallsListed(modes)) return null;
      return inText ? { id: 'identity-env-gitdir', reason: CHECK_REASON[kind] } : { id: 'identity-git-env', reason: gitDirEnvReason(inEnv) };
    }
    case 'askpass': {
      // The files are read only when a git call isn't a listed read.
      if (gitCallsListed(modes)) return null;
      const found = askpassFound(cx.env, cx.isWin, cx.pinnedGitconfig);
      return found.length === 0 ? null : { id: 'identity-git-env', reason: askpassReason(found) };
    }
    case 'git-config-literal':
      return gitConfigKeysLiteral(modes) ? null : { id: 'identity-git-config', reason: CHECK_REASON[kind] };
    default:
      fail('table');
  }
}

// ------------------------------------------------------------ the reliefs (PACT-187 T4b S4.2 to S4.4)

// S4.2: the whole call one Get-ChildItem env: pipeline, with only listed stages of literal words. The pipeline is one
// line: its spaces are spaces and tabs, and a call holding \r or \n is never a listing (envListing), since a line
// break starts a new statement that the relief would otherwise blind the rows to.
const ENV_WORD = String.raw`[^\s{@$(\[${'`'};&|'"]+`;
const ENV_LISTING_RE = new RegExp(String.raw`^[ \t]*(?:Get-ChildItem|gci|ls|dir)[ \t]+(?:env:\\|env:|Env:)(?:[ \t]*\|[ \t]*(?:(?:Where-Object|Select-Object|Sort-Object|Format-Table|Format-List)(?:[ \t]+${ENV_WORD})+|Out-String))*[ \t]*$`);
const TOKEN_KEY_TEXT = '(GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN)';
// S4.4: the pact's own token diagnostics, each printing only set, True or False.
const TOKEN_DIAG_BASH_RE = new RegExp(`^echo "${TOKEN_KEY_TEXT}=\\$\\{\\1:\\+set\\}"$`);
const TOKEN_DIAG_PS_RE = new RegExp(`^"${TOKEN_KEY_TEXT}=\\$\\(\\[bool\\]\\$env:\\1\\)"$`);

/** S4.4: whether a segment's raw text is exactly one of the pact's token diagnostics, in a shell that runs it. */
function tokenDiagnostic(seg, shell) {
  const text = seg.rawTokens.join(' ');
  return (shell !== 'powershell' && TOKEN_DIAG_BASH_RE.test(text)) || (shell !== 'bash' && TOKEN_DIAG_PS_RE.test(text));
}

// S4.3: env -u NODE_OPTIONS, then node, then the pact's gh-app.mjs or poster.mjs, then anything.
const NODE_PROGRAM_RE = /^(?:node|(?:\/|[A-Za-z]:[\\/]).*[\\/]node(?:\.exe)?)$/;
const PACT_TOOL_RE = /^(?:\/|[A-Za-z]:[\\/]|~(?=\/)|\$HOME(?=\/)).*\/\.pact\/tools\/(?:gh-app|poster)\.mjs$/;
const ENV_WORD_RE = /(?<![A-Za-z0-9_.$-])env(?:\.exe)?(?![A-Za-z0-9_.:-])/gi;

/** S4.3: whether a segment is the pact's own env -u NODE_OPTIONS form, as the only env in the call. */
function pactNodeEnv(seg, command) {
  const { tokens } = seg;
  if (tokens[0] !== 'env' || tokens[1] !== '-u' || tokens[2] !== 'NODE_OPTIONS') return false;
  if (!NODE_PROGRAM_RE.test(tokens[3] ?? '') || !PACT_TOOL_RE.test(tokens[4] ?? '')) return false;
  if (/[`$]/.test(tokens[3]) || /[`]/.test(tokens[4]) || /\$/.test(tokens[4].replace(/^\$HOME\//, ''))) return false;
  return [...command.matchAll(ENV_WORD_RE)].length === 1;
}

/** The gh environment's token keys, each of which the install sets empty. */
const GH_ENV_TOKEN_KEYS = Object.freeze(['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']);

/**
 * The keys of the hook's own environment that differ from what the install wrote (PACT-186): GH_CONFIG_DIR, when it
 * isn't the pact's gh config folder, compared as paths are; each token key that isn't empty; PACT_GH_PROVIDER, when it
 * isn't claude; GH_HOST, when it is set and not empty. Names only, never a value.
 */
function ghEnvLost(env, ghConfig, isWin) {
  const lost = [];
  const dir = getEnvVar(env, 'GH_CONFIG_DIR', isWin);
  if (!dir || normComparePath(dir, isWin) !== normComparePath(ghConfig, isWin)) lost.push('GH_CONFIG_DIR');
  for (const k of GH_ENV_TOKEN_KEYS) {
    const v = getEnvVar(env, k, isWin);
    if (v !== undefined && v !== '') lost.push(k);
  }
  if (getEnvVar(env, 'PACT_GH_PROVIDER', isWin) !== 'claude') lost.push('PACT_GH_PROVIDER');
  const host = getEnvVar(env, 'GH_HOST', isWin);
  if (host !== undefined && host !== '') lost.push('GH_HOST');
  return lost;
}

/** Whether a segment's text, lower-cased with `git.exe` read as git, holds `git` as a word, as GH_WORD_RE holds gh. */
const GIT_WORD_RE = /(?<![a-z0-9_.-])git(?![a-z0-9_.-])/;
const gitWordText = (/** @type {string} */ text) => text.toLowerCase().replaceAll('git.exe', 'git');
/** What gitEnvLost names when the pinned gitconfig isn't a regular file. */
const GITCONFIG_MISSING = 'the pinned gitconfig is missing';

/**
 * What the hook's own environment lost of the git environment the install wrote (PACT-187 S3.6): GIT_CONFIG_GLOBAL,
 * when missing or not the pinned gitconfig, compared as paths are; GIT_CONFIG_COUNT, GIT_CONFIG_PARAMETERS and
 * GIT_CONFIG_SYSTEM, when set and not empty; and the pinned gitconfig, when missing, a link or not a file. Names only,
 * never a value.
 * @param {object} env @param {string} expectedGitconfig @param {boolean} isWin @returns {string[]}
 */
function gitEnvLost(env, expectedGitconfig, isWin) {
  const lost = [];
  const global = getEnvVar(env, 'GIT_CONFIG_GLOBAL', isWin);
  if (!global || normComparePath(global, isWin) !== normComparePath(expectedGitconfig, isWin)) lost.push('GIT_CONFIG_GLOBAL');
  for (const k of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_SYSTEM']) {
    const v = getEnvVar(env, k, isWin);
    if (v !== undefined && v !== '') lost.push(k);
  }
  let file = false;
  try {
    const st = lstatSync(expectedGitconfig);
    file = !st.isSymbolicLink() && st.isFile();
  } catch {
    file = false;
  }
  if (!file) lost.push(GITCONFIG_MISSING);
  return lost;
}

/** The fixed reason for a git call refused because the hook's environment lost the git environment: the keys, never a value. */
const gitEnvReason = (/** @type {string[]} */ lost) => `The pact's guard blocks git here: this session's environment does not hold the git environment the install wrote (${lost.join(', ')}). A session opened before the install's apply keeps the environment it started with: restart the Claude Code session, or apply the install again.`;

/** The fixed reason for a gh call refused because the hook's environment lost the gh environment: the keys, never a value. */
const ghEnvReason = lost => `The pact's guard blocks gh here: this session's environment does not hold the gh environment the install wrote (${lost.join(', ')}). A session opened before the install's apply keeps the environment it started with: restart the Claude Code session.`;

/** The placeholder login the install writes as the gh config folder's hosts.yml: install-core's and gh-app.mjs's GH_PLACEHOLDER_HOSTS, held equal by a test. */
export const GH_PLACEHOLDER_HOSTS = 'github.com:\n    user: pact-no-login\n    oauth_token: pact-no-login\n    git_protocol: https\n';
const GH_HOSTS_MAX = 4096;

/**
 * Whether the gh config folder's hosts.yml is still the placeholder: a regular file, not a link, at most 4 KB, whose
 * bytes are the placeholder's. Without it, a gh.exe reached past the shim falls back to the owner's own login.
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
    const names = readdirSync(ghConfig);
    return names.length === 1 && names[0] === 'hosts.yml';
  } catch {
    return false;
  }
}

// env by any path, .exe or not, then its NAME=value words, then an option word: in a nested shell's string too.
const ENV_OPTION_RE = /(?:^|[\s;&|('"`/\\])env(?:\.exe)?\s+(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*-/i;

/**
 * Whether a segment runs env with an option word before its command (-S, -u, -i, -vC, --unset=, --split-string and
 * the rest): each can take the gh environment away in a spelling the env rows don't read. env NAME=value with no option
 * is left to the env rows.
 * @param {string[]} tokens
 */
function envWithOption(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (ENV_OPTION_RE.test(t)) return true;
    const name = t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\')) + 1).toLowerCase().replace(/\.exe$/, '');
    if (name !== 'env') continue;
    for (let k = i + 1; k < tokens.length; k++) {
      if (tokens[k].startsWith('-')) return true;
      if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[k])) break;
    }
  }
  return false;
}

/** The fixed reasons for the structural denies of a gh call: the case, never a value. */
const GH_ENV_OPTION_REASON = "The pact's guard blocks gh here: this call runs env with an option (such as -S, -u, -i or -C), which can take the gh environment away. Run gh without env options; env NAME=value with no option is judged by the env rules.";
// gh-config, gh_config (GH_CONFIG_DIR in any shell's spelling), its 8.3 name GH-CON~1, or the file it holds: the call could move or swap the
// placeholder login before gh runs. Quotes, escapes and line continuations may split the name (gh-co''nfig, gh-co$'n'fig, gh-con\fig,
// gh-con^fig, "hosts".yml). The name must not follow a letter or digit (high-confidence), read on the text as written, so "$P"gh-config and
// .pact\gh-config still count, and a digit closing an escape code (\x2f, \057) doesn't count as one.
const GH_CONFIG_SPLIT = String.raw`["'${'`'}^\\$\r\n]*`;
const GH_CONFIG_START = String.raw`(?:(?<![a-z0-9])|(?<=\\(?:x[0-9a-f]{1,2}|u[0-9a-f]{1,8}|[0-7]{1,3})))`;
const GH_CONFIG_NAMED_RE = new RegExp(`${GH_CONFIG_START}${['g', 'h', '[-_]', 'c', 'o', 'n', '[f~]'].join(GH_CONFIG_SPLIT)}|${['h', 'o', 's', 't', 's', '\\.', 'y', 'm', 'l'].join(GH_CONFIG_SPLIT)}`);
const GH_CONFIG_NAMED_REASON = "The pact's guard blocks gh here: this call names the pact's gh config folder (gh-config or GH_CONFIG_DIR) or its hosts.yml, which holds the placeholder login gh must read. Leave that folder to the install, and run gh in a call of its own.";
const GH_CONFIG_EXTRA_REASON = "The pact's guard blocks gh here: the pact's gh config folder holds a file besides hosts.yml, which gh could read in place of the placeholder login. gh-app.mjs status counts the folder's files; remove what the pact didn't write.";

/** The fixed reason for a gh call refused because hosts.yml isn't the placeholder: the file's name, never its content. */
const GH_HOSTS_REASON = "The pact's guard blocks gh here: the pact's gh config folder does not hold the placeholder hosts.yml the install wrote, so gh could reach your own login. Run the install's dry run, then its apply, to put it back.";

const isNames = v => Array.isArray(v) && v.length > 0 && v.every(n => typeof n === 'string' && (n === '*' || new RegExp(`^${NAME_TEXT}$`).test(n)));

// ------------------------------------------------------------ rule table parsing

const ID_RE = /^[a-z0-9-]{1,64}$/;
const isWords = v => Array.isArray(v) && v.length > 0 && v.every(w => typeof w === 'string' && w !== '');
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = n => Number.isSafeInteger(n) && n > 0;
const sameKeys = (o, keys) => isPlainObject(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

const SHAPES = {
  words: v => isWords(v) && v[0] !== '*' && v.at(-1) !== '*',
  contains: isWords,
  env: isNames,
  gitConfig: isWords,
  // PACT-187 T4b S3: a hook-only check the guard knows, never a static deny rule.
  identityCheck: v => typeof v === 'string' && IDENTITY_CHECKS.has(v),
};

function validateRules(rules) {
  if (!Array.isArray(rules)) fail('table');
  for (const r of rules) {
    const ok = isPlainObject(r) && typeof r.id === 'string' && ID_RE.test(r.id) && (r.decision === 'deny' || r.decision === 'ask');
    const kinds = ok ? Object.keys(SHAPES).filter(k => Object.hasOwn(r, k)) : [];
    if (kinds.length !== 1 || !SHAPES[kinds[0]](r[kinds[0]])) fail('table');
    // PACT-186: a row for one harness, and the options of the identity rows' kinds.
    if (Object.hasOwn(r, 'harness') && !PROVIDERS.includes(r.harness)) fail('table');
    if (kinds[0] === 'identityCheck' && (!Object.hasOwn(r, 'harness') || r.decision !== 'deny')) fail('table');
    if (Object.hasOwn(r, 'unless') && (kinds[0] !== 'env' || !ENV_UNLESS.has(r.unless))) fail('table');
    for (const flag of ['anyCase', 'wordEnd', 'flagCluster']) if (Object.hasOwn(r, flag) && (kinds[0] !== 'contains' || typeof r[flag] !== 'boolean')) fail('table');
    if (r.flagCluster === true && !/^-[a-z]$/.test(r.contains.at(-1))) fail('table');
  }
  return rules;
}

/** The rule table's text as its rules; backwards-compatible with callers before Spec 0009. */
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
    // PACT-186: ghEnv, true, marks the gh environment installed.
    const withGhEnv = isPlainObject(id) && Object.hasOwn(id, 'ghEnv');
    if (!sameKeys(id, withGhEnv ? ['enabled', 'posterOn', 'ghEnv'] : ['enabled', 'posterOn']) || id.enabled !== true || typeof id.posterOn !== 'boolean' || (withGhEnv && id.ghEnv !== true)) fail('table');
    identity = withGhEnv ? { enabled: true, posterOn: id.posterOn, ghEnv: true } : { enabled: true, posterOn: id.posterOn };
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
  // A row for one harness is that harness's hook's alone (PACT-186): answerCall judges it, with its provider.
  const rules = allRules.filter(r => !r.harness);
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
          if (ri < bestDenyIdx && containsMatch(segText, r.contains)) bestDenyIdx = ri;
        }
        if (bestDenyIdx === Infinity) {
          for (const { ri, r } of askContains) {
            if (ri < bestAskIdx && containsMatch(segText, r.contains)) bestAskIdx = ri;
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

// ------------------------------------------------------------ bounded file & pin reads

function readBounded(filePath, maxBytes) {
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
    return buf.subarray(0, total).toString('utf8');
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

function resolvePinPath(tableFile, pinFile) {
  try {
    if (pinFile !== undefined) return pinFile instanceof URL ? fileURLToPath(pinFile) : String(pinFile);
    const tbl = tableFile instanceof URL ? fileURLToPath(tableFile) : String(tableFile);
    return `${dirname(dirname(tbl))}/github.json`.replaceAll('\\', '/');
  } catch {
    fail('pin');
  }
}

function readPinFile(pinPath) {
  let st;
  try {
    st = lstatSync(pinPath);
  } catch (e) {
    if (e?.code === 'ENOENT') return null;
    fail('pin');
  }
  if (st.isSymbolicLink() || !st.isFile()) fail('pin');
  const text = readBounded(pinPath, PIN_MAX);
  if (text === null) fail('pin');
  let pin;
  try {
    pin = JSON.parse(text);
  } catch {
    fail('pin');
  }
  if (
    !sameKeys(pin, ['owner', 'apps']) ||
    !sameKeys(pin.owner, ['login', 'id']) ||
    typeof pin.owner.login !== 'string' ||
    !LOGIN_RE.test(pin.owner.login) ||
    !isId(pin.owner.id) ||
    !isPlainObject(pin.apps)
  ) {
    fail('pin');
  }
  for (const [p, a] of Object.entries(pin.apps)) {
    if (!PROVIDERS.includes(p) || !sameKeys(a, ['app_id', 'slug', 'bot_login', 'bot_id'])) fail('pin');
    if (!isId(a.app_id) || !isId(a.bot_id) || typeof a.slug !== 'string' || !SLUG_RE.test(a.slug) || a.bot_login !== `${a.slug}[bot]`) fail('pin');
  }
  return pin;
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

const isGitHubHost = host => host === 'github.com' || host.endsWith('.github.com');

function normalizeHost(raw) {
  if (typeof raw !== 'string') return null;
  const h = raw.toLowerCase().replace(/\.+$/, '');
  return HOST_RE.test(h) ? h : null;
}

// ------------------------------------------------------------ segment inspection (env / git / gh)

function inspectEnvSplitOrUnknown(tokens, envIdx) {
  const ev = scanEnvWrapper(tokens, envIdx);
  if (!ev.hasSplit && !ev.unknownFlag) return null;
  const tail = tokens.slice(ev.hasSplit ? envIdx + 1 : ev.next);
  const hasGhTok = tail.some(t => programName(t) === 'gh');
  const hasGitTok = tail.some(t => programName(t) === 'git');
  if (ev.hasSplit) {
    const arg = ev.splitArg ?? '';
    const badSplit = arg === '' || /[\\$'"`;|&(){}<>\r\n=]/.test(arg) || /\bgh\b/i.test(arg) || /\bgit\b/i.test(arg);
    const kind = hasGhTok || /\bgh\b/i.test(arg) ? 'gh' : hasGitTok || /\bgit\b/i.test(arg) ? 'git' : badSplit ? 'ambiguous' : null;
    return { type: 'env-split', kind, hasGhTok, hasGitTok, badSplit };
  }
  // Unknown env flag (including GNU long-option abbreviations like `--sp` / `--split`): fail closed on remaining tokens.
  if (hasGhTok || tail.some(t => /\bgh\b/i.test(t))) return { type: 'env-unknown', kind: 'gh' };
  if (hasGitTok || tail.some(t => /\bgit\b/i.test(t))) return { type: 'env-unknown', kind: 'git' };
  if (/^--sp/i.test(tail[0] ?? '')) {
    const first = tail[0];
    const eqIdx = first.indexOf('=');
    const spArgs = eqIdx !== -1 ? [first.slice(eqIdx + 1), ...tail.slice(1)] : tail.slice(1);
    if (spArgs.length === 0 || spArgs.some(a => a === '' || /[\\$'"`;|&(){}<>\r\n=]/.test(a))) {
      return { type: 'env-unknown', kind: 'ambiguous' };
    }
    return null;
  }
  if (tail.some(t => /[\\$'"`;|&(){}<>\r\n=]/.test(t))) return { type: 'env-unknown', kind: 'ambiguous' };
  return null;
}

function inspectWrapperUnknown(tokens, idx) {
  const t = tokens[idx];
  if (!t) return null;
  const b = base(t);
  if (t.length >= 3 && ENV_BIN.test(b)) return inspectEnvSplitOrUnknown(tokens, idx);
  let tail = null;
  if (b === 'time') {
    const tw = scanTimeWrapper(tokens, idx);
    if (tw.unknownFlag) tail = tokens.slice(tw.next);
  } else if (TIMEOUT_BIN.test(b)) {
    const tw = scanTimeoutWrapper(tokens, idx);
    if (tw.unknownFlag) tail = tokens.slice(tw.next);
  } else if (t.length >= 4 && MISE.test(b)) {
    const mw = scanMiseWrapper(tokens, idx);
    if (mw.matched && mw.unknownFlag) tail = tokens.slice(mw.next);
  }
  if (!tail) return null;
  if (tail.some(x => programName(x) === 'gh' || /\bgh\b/i.test(x))) return { type: 'wrapper-unknown', kind: 'gh' };
  if (tail.some(x => programName(x) === 'git' || /\bgit\b/i.test(x))) return { type: 'wrapper-unknown', kind: 'git' };
  return null;
}

function parseGitSegment(tokens, at) {
  const args = tokens.slice(at + 1);
  if (args.length === 1 && (args[0] === '--version' || args[0] === '--help')) {
    return { isGuarded: false };
  }
  let i = 0;
  const dirs = [];
  const cOpts = [];
  const configEnvOpts = [];
  let hasGitDirOpt = false;
  let hasConfigEnvOpt = false;
  let hasExecPathOpt = false;
  let hasUnknownLeadingOpt = false;

  while (i < args.length) {
    const t = args[i];
    if (!t.startsWith('-') || t === '-') break;
    if (t === '--') {
      hasUnknownLeadingOpt = true;
      break;
    }
    if (t === '-C') {
      if (i + 1 >= args.length) {
        hasUnknownLeadingOpt = true;
        break;
      }
      dirs.push(args[i + 1]);
      i += 2;
    } else if (t.startsWith('-C') && t.length > 2) {
      dirs.push(t.slice(2));
      i++;
    } else if (t === '-c') {
      if (i + 1 >= args.length) {
        hasUnknownLeadingOpt = true;
        break;
      }
      cOpts.push({ rawIdx: at + 1 + i + 1, val: args[i + 1] });
      i += 2;
    } else if (t.startsWith('-c') && t.length > 2) {
      cOpts.push({ rawIdx: at + 1 + i, val: t.slice(2) });
      i++;
    } else if (t === '--exec-path' || t.startsWith('--exec-path=')) {
      hasExecPathOpt = true;
      i++;
    } else if (
      t === '--git-dir' || t === '--work-tree' || t === '--namespace' ||
      t === '--config-env' || t === '--super-prefix' || t === '--list-cmds' || t === '--attr-source'
    ) {
      if (i + 1 >= args.length) {
        hasUnknownLeadingOpt = true;
        break;
      }
      if (t === '--git-dir') hasGitDirOpt = true;
      if (t === '--config-env') {
        hasConfigEnvOpt = true;
        configEnvOpts.push(args[i + 1]);
      }
      i += 2;
    } else if (
      t.startsWith('--git-dir=') || t.startsWith('--work-tree=') || t.startsWith('--namespace=') ||
      t.startsWith('--config-env=') || t.startsWith('--super-prefix=') || t.startsWith('--list-cmds=') || t.startsWith('--attr-source=')
    ) {
      if (t.startsWith('--git-dir=')) hasGitDirOpt = true;
      if (t.startsWith('--config-env=')) {
        hasConfigEnvOpt = true;
        configEnvOpts.push(t.slice('--config-env='.length));
      }
      i++;
    } else if (GIT_GLOBAL_NOARG_OPTS.has(t)) {
      i++;
    } else {
      hasUnknownLeadingOpt = true;
      break;
    }
  }

  const hasAliasOpt =
    cOpts.some(co => GIT_ALIAS_KEY_RE.test(co.val.includes('=') ? co.val.slice(0, co.val.indexOf('=')) : co.val)) ||
    configEnvOpts.some(ce => GIT_ALIAS_KEY_RE.test(ce.includes('=') ? ce.slice(0, ce.indexOf('=')) : ce));
  const rawSubcmd = !hasUnknownLeadingOpt && i < args.length && !args[i].startsWith('-') ? args[i] : null;
  const subcmd = rawSubcmd ? rawSubcmd.replaceAll('\\', '') : null;
  const subcmdTokenIdx = rawSubcmd ? at + 1 + i : -1;
  const subArgs = rawSubcmd ? args.slice(i + 1) : [];
  const isGuarded = hasUnknownLeadingOpt || hasAliasOpt || (subcmd !== null && GIT_WRITE_SUBCOMMANDS.has(subcmd));
  return { isGuarded, dirs, cOpts, hasGitDirOpt, hasConfigEnvOpt, hasExecPathOpt, hasUnknownLeadingOpt, hasAliasOpt, subcmd, subcmdTokenIdx, subArgs };
}

function parseGitPushTarget(subArgs) {
  let i = 0;
  let repoOpt = null;
  let unknownFlag = false;
  let positionalRepo = null;
  let afterDashes = false;

  while (i < subArgs.length) {
    const t = subArgs[i];
    if (!afterDashes && t === '--') {
      afterDashes = true;
      i++;
      continue;
    }
    if (!afterDashes && t.startsWith('-') && t !== '-') {
      if (GIT_PUSH_NOARG_OPTS.has(t)) {
        i++;
      } else if (GIT_PUSH_EQ_ONLY_OPTS.has(t) || t.startsWith('--force-with-lease=') || t.startsWith('--recurse-submodules=') || t.startsWith('--signed=')) {
        i++;
      } else if (GIT_PUSH_VALUE_OPTS.has(t)) {
        if (i + 1 >= subArgs.length) {
          unknownFlag = true;
          break;
        }
        if (t === '--repo') repoOpt = subArgs[i + 1];
        i += 2;
      } else if (t.startsWith('-o') && t.length > 2) {
        i++;
      } else if (t.startsWith('--push-option=') || t.startsWith('--receive-pack=') || t.startsWith('--exec=') || t.startsWith('--repo=')) {
        if (t.startsWith('--repo=')) repoOpt = t.slice('--repo='.length);
        i++;
      } else {
        unknownFlag = true;
        break;
      }
    } else {
      positionalRepo = t;
      break;
    }
  }
  return { unknownFlag, target: positionalRepo ?? repoOpt, fromPositional: positionalRepo !== null };
}

// ------------------------------------------------------------ gh parsing

/** Shared `gh api` parser used by both `isGhWrite` and `ownerScope`. */
function parseGhApi(restArgs) {
  let i = 0;
  let afterDashes = false;
  let sawHelp = false;
  let unknownFlag = false;
  let endpoint = null;
  let lastMethod = null;
  let nonReadMethod = false;
  let hasWriteField = false;
  let hasInput = false;
  let hasAtFile = false;
  const fieldValues = [];
  const extraPositional = [];
  const apiHostnames = [];

  const recordMethod = val => {
    const m = val.toUpperCase();
    lastMethod = m;
    if (m !== 'GET' && m !== 'HEAD') nonReadMethod = true;
  };

  while (i < restArgs.length) {
    const t = restArgs[i];
    if (!afterDashes && t === '--') {
      afterDashes = true;
      i++;
      continue;
    }
    if (!afterDashes && t.startsWith('-') && t !== '-') {
      if (GH_API_NOARG_FLAGS.has(t)) {
        if (t === '--help' || (t === '-h' && restArgs.length === 1)) sawHelp = true;
        i++;
        continue;
      }
      if (GH_API_VALUE_FLAGS.has(t)) {
        if (i + 1 >= restArgs.length) {
          unknownFlag = true;
          break;
        }
        const val = restArgs[i + 1];
        if (t === '-X' || t === '--method') recordMethod(val);
        else if (t === '--hostname') apiHostnames.push(val);
        else if (GH_API_WRITE_FLAGS.has(t)) {
          hasWriteField = true;
          fieldValues.push(val);
          if (t === '--input') hasInput = true;
          if ((t === '-F' || t === '--field') && val.includes('@')) hasAtFile = true;
        }
        i += 2;
        continue;
      }
      if (t.startsWith('-X') && t.length > 2) {
        recordMethod(t.slice(2));
        i++;
      } else if (t.startsWith('--method=')) {
        recordMethod(t.slice('--method='.length));
        i++;
      } else if (t.startsWith('--hostname=')) {
        apiHostnames.push(t.slice('--hostname='.length));
        i++;
      } else if (t.startsWith('-f') && t.length > 2) {
        hasWriteField = true;
        fieldValues.push(t.slice(2));
        i++;
      } else if (t.startsWith('--raw-field=')) {
        hasWriteField = true;
        fieldValues.push(t.slice('--raw-field='.length));
        i++;
      } else if (t.startsWith('-F') && t.length > 2) {
        const val = t.slice(2);
        hasWriteField = true;
        fieldValues.push(val);
        if (val.includes('@')) hasAtFile = true;
        i++;
      } else if (t.startsWith('--field=')) {
        const val = t.slice('--field='.length);
        hasWriteField = true;
        fieldValues.push(val);
        if (val.includes('@')) hasAtFile = true;
        i++;
      } else if (t.startsWith('--input=')) {
        hasWriteField = true;
        hasInput = true;
        fieldValues.push(t.slice('--input='.length));
        i++;
      } else if (
        (t.startsWith('-H') && t.length > 2) || (t.startsWith('-q') && t.length > 2) ||
        (t.startsWith('-t') && t.length > 2) || t.startsWith('--header=') ||
        t.startsWith('--jq=') || t.startsWith('--template=') ||
        t.startsWith('--cache=') || t.startsWith('--preview=')
      ) {
        i++;
      } else if (/^-[pih]+$/.test(t)) {
        i++;
      } else {
        unknownFlag = true;
        i++;
      }
      continue;
    }

    if (endpoint === null) endpoint = t;
    else extraPositional.push(t);
    i++;
  }

  return { sawHelp, unknownFlag, endpoint, lastMethod, nonReadMethod, hasWriteField, hasInput, hasAtFile, fieldValues, extraPositional, apiHostnames };
}

function consumeGhGlobalFlag(args, idx, repos, hostnames) {
  const t = args[idx];
  if (t === '-R' || t === '--repo') {
    if (idx + 1 >= args.length) return { matched: true, ok: false, next: idx + 1 };
    repos.push(args[idx + 1]);
    return { matched: true, ok: true, next: idx + 2 };
  }
  if (t.startsWith('-R') && t.length > 2) {
    repos.push(t.slice(2));
    return { matched: true, ok: true, next: idx + 1 };
  }
  if (t.startsWith('--repo=')) {
    repos.push(t.slice('--repo='.length));
    return { matched: true, ok: true, next: idx + 1 };
  }
  if (t === '--hostname') {
    if (idx + 1 >= args.length) return { matched: true, ok: false, next: idx + 1 };
    hostnames.push(args[idx + 1]);
    return { matched: true, ok: true, next: idx + 2 };
  }
  if (t.startsWith('--hostname=')) {
    hostnames.push(t.slice('--hostname='.length));
    return { matched: true, ok: true, next: idx + 1 };
  }
  return { matched: false };
}

function parseGhSegment(tokens, at) {
  const args = tokens.slice(at + 1);
  if (args.length === 0) return { isWrite: false };

  const globalRepos = [];
  const globalHostnames = [];
  let idx = 0;

  while (idx < args.length) {
    const g = consumeGhGlobalFlag(args, idx, globalRepos, globalHostnames);
    if (g.matched) {
      if (!g.ok) return { isWrite: true, accountScoped: true, unknownFlag: true };
      idx = g.next;
      continue;
    }
    break;
  }

  if (idx >= args.length) return { isWrite: false };
  if (args[idx] === '-h' && idx === args.length - 1) return { isWrite: false };
  if (args[idx] === '--help' || args[idx] === '--version') return { isWrite: false };
  if (args[idx].startsWith('-')) return { isWrite: true, accountScoped: true, unknownFlag: true };

  const group = args[idx].replaceAll('\\', '');
  if (GH_READ_ONLY_GROUPS.has(group) || GH_EXEMPT_GROUPS.has(group)) return { isWrite: false };

  const restArgs = args.slice(idx + 1);
  if (group === 'api') {
    const api = parseGhApi(restArgs);
    if (api.sawHelp && !api.unknownFlag) return { isWrite: false };
    let isWrite;
    if (api.unknownFlag || api.endpoint === null) {
      isWrite = true;
    } else {
      const epNoQf = api.endpoint.split(/[?#]/, 1)[0];
      if (/^\/?graphql$/.test(epNoQf)) {
        isWrite = api.nonReadMethod || api.hasInput || api.hasAtFile || [api.endpoint, ...api.fieldValues, ...api.extraPositional].some(v => /\bmutation\b/i.test(v));
      } else if (api.nonReadMethod || (api.lastMethod !== null && api.lastMethod !== 'GET' && api.lastMethod !== 'HEAD')) {
        isWrite = true;
      } else if (api.lastMethod !== null) {
        isWrite = false;
      } else {
        isWrite = api.hasWriteField;
      }
    }
    if (!isWrite) return { isWrite: false };
    return {
      isWrite: true,
      group: 'api',
      verb: null,
      isFreeText: false,
      api,
      globalRepos,
      hostnames: [...globalHostnames, ...api.apiHostnames],
      unknownFlag: api.unknownFlag,
    };
  }

  const readVerbs = GH_READ_VERBS[group];
  if (!readVerbs) {
    if (restArgs.length === 1 && restArgs[0] === '-h' && group !== 'auth') return { isWrite: false };
    if (restArgs.length >= 1 && restArgs[0] === '--help') return { isWrite: false };
    return { isWrite: true, group, verb: null, isFreeText: false, accountScoped: true, globalRepos, hostnames: globalHostnames, restArgs };
  }

  let k = 0;
  while (k < restArgs.length) {
    const g = consumeGhGlobalFlag(restArgs, k, globalRepos, globalHostnames);
    if (g.matched) {
      if (!g.ok) return { isWrite: true, group, verb: null, isFreeText: false, accountScoped: true, unknownFlag: true };
      k = g.next;
      continue;
    }
    break;
  }

  if (k >= restArgs.length) return { isWrite: true, group, verb: null, isFreeText: false, accountScoped: true };
  if (restArgs[k] === '-h' && k === restArgs.length - 1 && group !== 'auth') return { isWrite: false };
  if (restArgs[k] === '--help') return { isWrite: false };
  if (restArgs[k].startsWith('-')) return { isWrite: true, group, verb: null, isFreeText: false, accountScoped: true, unknownFlag: true };

  const verb = restArgs[k].replaceAll('\\', '');
  const afterVerb = restArgs.slice(k + 1);

  let hIdx = 0;
  const checkRepos = [...globalRepos];
  const checkHosts = [...globalHostnames];
  while (hIdx < afterVerb.length) {
    const g = consumeGhGlobalFlag(afterVerb, hIdx, checkRepos, checkHosts);
    if (g.matched && g.ok) {
      hIdx = g.next;
      continue;
    }
    break;
  }
  if (hIdx < afterVerb.length) {
    if (afterVerb[hIdx] === '-h' && hIdx === afterVerb.length - 1 && group !== 'auth') return { isWrite: false };
    if (afterVerb[hIdx] === '--help') return { isWrite: false };
  }

  if (readVerbs.has(verb)) {
    if (group === 'auth' && verb === 'status') {
      const hasShowToken = restArgs.slice(0, restArgs.includes('--') ? restArgs.indexOf('--') : restArgs.length)
        .some(rawTok => {
          const tok = rawTok.replaceAll('\\', '');
          return /^-[A-Za-z]*t/.test(tok) || tok === '--show-token' || tok.startsWith('--show-token=');
        });
      if (hasShowToken) {
        return { isWrite: true, group, verb, isFreeText: false, accountScoped: true, globalRepos, hostnames: globalHostnames, afterVerb };
      }
    }
    return { isWrite: false };
  }

  const isFreeText = Boolean(GH_FREE_TEXT_WRITES[group]?.has(verb));
  return { isWrite: true, group, verb, isFreeText, accountScoped: group === 'auth' || group === 'stack', globalRepos, hostnames: globalHostnames, restArgs, afterVerb };
}

// ------------------------------------------------------------ URL, shorthand & repo-owner scoping

// ownerLogin is null for a git write, which matches every GitHub repo: the guard
// can't ask GitHub where the app is installed, so gh-app.mjs's credential helper
// decides app or owner (spec 0012). A gh write passes the owner's login, since
// gh-app.mjs gh has no such fallback.
function resolveOwnerMatch(host, owner, ownerLogin) {
  if (!isGitHubHost(host)) return false;
  if (ownerLogin === null || !LOGIN_RE.test(owner)) return true;
  return owner.toLowerCase() === ownerLogin.toLowerCase();
}

function evalRepoUrl(raw, ownerLogin) {
  if (typeof raw !== 'string' || raw === '' || /\s/.test(raw)) return { ok: false };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    if (!/^(?:https?|ssh|git):\/\//i.test(raw)) return { ok: false };
    const afterScheme = raw.slice(raw.indexOf('://') + 3);
    const slashIdx = afterScheme.indexOf('/');
    if (slashIdx === -1) return { ok: false };
    const rawPath = afterScheme.slice(slashIdx).split(/[?#]/, 1)[0];
    if (rawPath.includes('//') || rawPath.includes('%')) return { ok: false };
    const trimmed = rawPath.endsWith('/') && rawPath.length > 1 ? rawPath.slice(1, -1) : rawPath.slice(1);
    const segs = trimmed.split('/');
    if (segs.length < 2 || segs.some(s => s === '' || s === '.' || s === '..')) return { ok: false };
    let u;
    try {
      u = new URL(raw);
    } catch {
      return { ok: false };
    }
    const host = u.hostname.toLowerCase().replace(/\.+$/, '');
    if (!host) return { ok: false };
    return { ok: true, host, owner: segs[0], match: resolveOwnerMatch(host, segs[0], ownerLogin) };
  }
  const scp = /^[^@/\s]+@([^:@/\s]+):([^/\s].*)$/.exec(raw);
  if (scp) {
    const host = scp[1].toLowerCase().replace(/\.+$/, '');
    const rawPath = scp[2];
    if (!host || rawPath.includes('//') || rawPath.includes('%')) return { ok: false };
    const trimmed = rawPath.endsWith('/') && rawPath.length > 1 ? rawPath.slice(0, -1) : rawPath;
    const segs = trimmed.split('/');
    if (segs.length < 2 || segs.some(s => s === '' || s === '.' || s === '..')) return { ok: false };
    return { ok: true, host, owner: segs[0], match: resolveOwnerMatch(host, segs[0], ownerLogin) };
  }
  return { ok: false };
}

function evalRepoShorthand(raw, ownerLogin) {
  if (typeof raw !== 'string' || raw === '' || /\s/.test(raw)) return { ok: false };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^[^@/\s]+@[^:@/\s]+:/.test(raw)) {
    return evalRepoUrl(raw, ownerLogin);
  }
  if (raw.includes('%') || raw.includes('//')) return { ok: false };
  const segs = raw.split('/');
  if (segs.some(s => s === '' || s === '.' || s === '..')) return { ok: false };
  if (segs.length === 2) {
    if (!LOGIN_RE.test(segs[0])) return { ok: false };
    return { ok: true, host: 'github.com', owner: segs[0], match: segs[0].toLowerCase() === ownerLogin.toLowerCase() };
  }
  if (segs.length === 3) {
    const host = normalizeHost(segs[0]);
    if (!host || !LOGIN_RE.test(segs[1])) return { ok: false };
    return { ok: true, host, owner: segs[1], match: resolveOwnerMatch(host, segs[1], ownerLogin) };
  }
  return { ok: false };
}

// ------------------------------------------------------------ Step 2: plain-text .git/config & symlink guard

function rejectUnsafePathShape(rawPath, isWin) {
  if (typeof rawPath !== 'string' || rawPath === '' || /\0/.test(rawPath)) return true;
  if (/^[\\/]{2}/.test(rawPath) || /^[\\/]\?\?[\\/]/.test(rawPath)) return true;
  if (/^[A-Za-z]:(?![\\/])/.test(rawPath)) return true;
  if (isWin && /^[\\/]/.test(rawPath)) return true;
  return false;
}

function parseRootAndParts(rawPath, isWin) {
  if (isWin) {
    const m = /^([A-Za-z]:)[\\/](.*)$/.exec(rawPath);
    if (m) return { isAbs: true, root: `${m[1]}/`, parts: m[2].split(/[\\/]+/) };
    return { isAbs: false, root: null, parts: rawPath.split(/[\\/]+/) };
  }
  if (rawPath.startsWith('/')) return { isAbs: true, root: '/', parts: rawPath.slice(1).split(/\/+/) };
  return { isAbs: false, root: null, parts: rawPath.split(/\/+/) };
}

function splitAbsPath(absPath, isWin) {
  const { root, parts } = parseRootAndParts(absPath, isWin);
  return { root, parts: parts.filter(p => p !== '' && p !== '.') };
}

function buildAbsPath(root, parts) {
  if (parts.length === 0) return root;
  return root.endsWith('/') ? `${root}${parts.join('/')}` : `${root}/${parts.join('/')}`;
}

/**
 * Resolve `rawPath` relative to `baseAbs` checking every directory component
 * via `lstatSync` BEFORE collapsing `..`, rejecting symlinks/junctions/UNC paths.
 */
function resolveNoSymlinks(baseAbs, rawPath, platform, { expectDir = false, expectFile = false } = {}) {
  const isWin = platform === 'win32';
  if (rejectUnsafePathShape(rawPath, isWin)) return null;
  const parsed = parseRootAndParts(rawPath, isWin);
  let root;
  let curParts;

  if (parsed.isAbs) {
    root = parsed.root;
    curParts = [];
  } else {
    if (typeof baseAbs !== 'string' || rejectUnsafePathShape(baseAbs, isWin)) return null;
    const baseParsed = parseRootAndParts(baseAbs, isWin);
    if (!baseParsed.isAbs) return null;
    const verifiedBase = resolveNoSymlinks(null, baseAbs, platform, { expectDir: true });
    if (!verifiedBase) return null;
    const split = splitAbsPath(verifiedBase, isWin);
    root = split.root;
    curParts = split.parts;
  }

  try {
    const rst = lstatSync(root);
    if (rst.isSymbolicLink() || !rst.isDirectory()) return null;
  } catch {
    return null;
  }

  const meaningful = parsed.parts.filter(p => p !== '' && p !== '.');
  for (let i = 0; i < meaningful.length; i++) {
    const seg = meaningful[i];
    const isLast = i === meaningful.length - 1;
    if (seg === '..') {
      const curPath = buildAbsPath(root, curParts);
      try {
        const st = lstatSync(curPath);
        if (st.isSymbolicLink() || !st.isDirectory()) return null;
      } catch {
        return null;
      }
      if (curParts.length > 0) curParts.pop();
    } else {
      curParts.push(seg);
      const nextPath = buildAbsPath(root, curParts);
      let st;
      try {
        st = lstatSync(nextPath);
      } catch {
        return null;
      }
      if (st.isSymbolicLink()) return null;
      if (!isLast) {
        if (!st.isDirectory()) return null;
      } else {
        if (expectDir && !st.isDirectory()) return null;
        if (expectFile && !st.isFile()) return null;
      }
    }
  }

  const finalPath = buildAbsPath(root, curParts);
  try {
    const fst = lstatSync(finalPath);
    if (fst.isSymbolicLink()) return null;
    if (expectDir && !fst.isDirectory()) return null;
    if (expectFile && !fst.isFile()) return null;
    const real = realpathSync(finalPath);
    if (/^[\\/]{2}/.test(real)) return null;
  } catch {
    return null;
  }
  return finalPath;
}

function parentOf(dirPath, isWin) {
  const { root, parts } = splitAbsPath(dirPath, isWin);
  if (parts.length === 0) return dirPath;
  return buildAbsPath(root, parts.slice(0, -1));
}

function parseGitIni(text) {
  let hasInclude = false;
  let hasUrlRewrite = false;
  let worktreeConfigRaw;
  let remotePushDefault = false;
  let hasBranchRemote = false;
  let hasGhResolved = false;
  const remotes = new Map();

  const ensureRemote = name => {
    let r = remotes.get(name);
    if (!r) {
      r = { urls: [], pushurls: [] };
      remotes.set(name, r);
    }
    return r;
  };

  let curSection = '';
  let curSub = '';
  const lines = text.split(/\r?\n/);

  const scanPhysicalLine = (rawLine, inQ) => {
    for (let k = 0; k < rawLine.length; k++) {
      const ch = rawLine[k];
      if (inQ) {
        if (ch === '\\' && k + 1 < rawLine.length) k++;
        else if (ch === '"') inQ = false;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === '#' || ch === ';') return { text: rawLine.slice(0, k), hasComment: true, inQ };
      }
    }
    return { text: rawLine, hasComment: false, inQ };
  };

  for (let li = 0; li < lines.length; li++) {
    let line = '';
    let inQ = false;
    for (;;) {
      const scanned = scanPhysicalLine(lines[li], inQ);
      inQ = scanned.inQ;
      if (scanned.hasComment) {
        line += scanned.text;
        break;
      }
      let trailingSlashes = 0;
      for (let k = scanned.text.length - 1; k >= 0 && scanned.text[k] === '\\'; k--) trailingSlashes++;
      if (trailingSlashes % 2 === 1 && li + 1 < lines.length) {
        line += scanned.text.slice(0, -1);
        li++;
      } else {
        line += scanned.text;
        break;
      }
    }
    const trimmed = line.trim();
    if (!trimmed || trimmed[0] === '#' || trimmed[0] === ';') continue;

    if (trimmed[0] === '[') {
      const closeIdx = trimmed.indexOf(']');
      if (closeIdx === -1) return { invalid: true };
      const header = trimmed.slice(1, closeIdx).trim();
      const qStart = header.indexOf('"');
      if (qStart === -1) {
        const dot = header.indexOf('.');
        if (dot === -1) {
          curSection = header.toLowerCase();
          curSub = '';
        } else {
          curSection = header.slice(0, dot).trim().toLowerCase();
          curSub = header.slice(dot + 1).trim();
        }
      } else {
        curSection = header.slice(0, qStart).trim().toLowerCase();
        const qEnd = header.lastIndexOf('"');
        if (qEnd <= qStart) return { invalid: true };
        curSub = header.slice(qStart + 1, qEnd).replace(/\\(.)/g, '$1');
      }
      if (curSection === 'include' || curSection === 'includeif') hasInclude = true;
      if (curSection === 'remote' && curSub) ensureRemote(curSub);
      continue;
    }

    const eqIdx = trimmed.indexOf('=');
    const key = (eqIdx === -1 ? trimmed : trimmed.slice(0, eqIdx)).trim().toLowerCase();
    let val = '';
    if (eqIdx === -1) {
      val = null;
    } else {
      const rawVal = trimmed.slice(eqIdx + 1).trimStart();
      if (rawVal.startsWith('"')) {
        let out = '';
        let k = 1;
        while (k < rawVal.length && rawVal[k] !== '"') {
          if (rawVal[k] === '\\' && k + 1 < rawVal.length) {
            const esc = rawVal[k + 1];
            out += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc === 'b' ? '\b' : esc;
            k += 2;
          } else {
            out += rawVal[k++];
          }
        }
        val = out;
      } else {
        let end = rawVal.length;
        for (let k = 0; k < rawVal.length; k++) {
          if (rawVal[k] === '#' || rawVal[k] === ';') {
            end = k;
            break;
          }
        }
        val = rawVal.slice(0, end).trimEnd();
      }
    }

    if (curSection === 'url' && (key === 'insteadof' || key === 'pushinsteadof')) hasUrlRewrite = true;
    if (curSection === 'extensions' && key === 'worktreeconfig') worktreeConfigRaw = val;
    if (curSection === 'remote' && !curSub && key === 'pushdefault') remotePushDefault = true;
    if (curSection === 'branch' && (key === 'remote' || key === 'pushremote')) hasBranchRemote = true;
    if (curSection === 'remote' && curSub) {
      const rem = ensureRemote(curSub);
      if (key === 'url' && val) rem.urls.push(val);
      else if (key === 'pushurl' && val) rem.pushurls.push(val);
      else if (key === 'gh-resolved') hasGhResolved = true;
    }
  }

  return { invalid: false, hasInclude, hasUrlRewrite, worktreeConfigRaw, remotePushDefault, hasBranchRemote, hasGhResolved, remotes };
}

const isGitTruthy = v => v === null || /^(?:true|yes|on|1)$/i.test(String(v).trim());

function resolveCwdRepoScope({ cwd, dirs, explicitRemoteName, isGitPush, isGh, ownerLogin, platform }) {
  const isWin = platform === 'win32';
  if (typeof cwd !== 'string' || (isWin ? !/^[A-Za-z]:[\\/]/.test(cwd) : !cwd.startsWith('/'))) {
    return { match: true };
  }
  let targetDir = resolveNoSymlinks(null, cwd, platform, { expectDir: true });
  if (!targetDir) return { match: true };

  for (const d of dirs) {
    targetDir = resolveNoSymlinks(targetDir, d, platform, { expectDir: true });
    if (!targetDir) return { match: true };
  }

  let dir = targetDir;
  let gitdir = null;
  let common = null;
  for (;;) {
    const sp = splitAbsPath(dir, isWin);
    const dotGit = buildAbsPath(sp.root, [...sp.parts, '.git']);
    let st;
    try {
      st = lstatSync(dotGit);
    } catch (e) {
      if (e?.code === 'ENOENT') {
        const parent = parentOf(dir, isWin);
        if (parent === dir) return { match: true };
        dir = parent;
        continue;
      }
      return { match: true };
    }
    if (st.isSymbolicLink()) return { match: true };
    if (st.isDirectory()) {
      const verified = resolveNoSymlinks(null, dotGit, platform, { expectDir: true });
      if (!verified) return { match: true };
      gitdir = verified;
      common = verified;
      break;
    }
    if (st.isFile()) {
      const content = readBounded(dotGit, GITCONFIG_MAX);
      if (content === null) return { match: true };
      const firstLine = content.split(/\r?\n/, 1)[0];
      const gm = /^gitdir:\s*(.+?)\s*$/.exec(firstLine);
      if (!gm) return { match: true };
      gitdir = resolveNoSymlinks(dir, gm[1], platform, { expectDir: true });
      if (!gitdir) return { match: true };
      const commondirFile = `${gitdir}/commondir`;
      let cst;
      try {
        cst = lstatSync(commondirFile);
      } catch (e) {
        if (e?.code === 'ENOENT') {
          common = gitdir;
          break;
        }
        return { match: true };
      }
      if (cst.isSymbolicLink() || !cst.isFile()) return { match: true };
      const cText = readBounded(commondirFile, GITCONFIG_MAX);
      if (cText === null) return { match: true };
      const cLine = cText.split(/\r?\n/, 1)[0].trim();
      common = resolveNoSymlinks(gitdir, cLine, platform, { expectDir: true });
      if (!common) return { match: true };
      break;
    }
    return { match: true };
  }

  const commonCfgPath = resolveNoSymlinks(common, 'config', platform, { expectFile: true });
  if (!commonCfgPath) return { match: true };
  const commonText = readBounded(commonCfgPath, GITCONFIG_MAX);
  if (commonText === null) return { match: true };
  const cfg = parseGitIni(commonText);
  if (cfg.invalid || cfg.hasInclude || cfg.hasUrlRewrite) return { match: true };

  if (cfg.worktreeConfigRaw !== undefined && cfg.worktreeConfigRaw !== '' && isGitTruthy(cfg.worktreeConfigRaw)) {
    const wtPath = `${gitdir}/config.worktree`;
    let wst;
    try {
      wst = lstatSync(wtPath);
    } catch (e) {
      wst = e?.code === 'ENOENT' ? null : false;
    }
    if (wst === false) return { match: true };
    if (wst !== null) {
      const verifiedWt = resolveNoSymlinks(gitdir, 'config.worktree', platform, { expectFile: true });
      if (!verifiedWt) return { match: true };
      const wtText = readBounded(verifiedWt, GITCONFIG_MAX);
      if (wtText === null) return { match: true };
      const wtCfg = parseGitIni(wtText);
      if (wtCfg.invalid || wtCfg.hasInclude || wtCfg.hasUrlRewrite) return { match: true };
      if (wtCfg.remotePushDefault) cfg.remotePushDefault = true;
      if (wtCfg.hasBranchRemote) cfg.hasBranchRemote = true;
      if (wtCfg.hasGhResolved) cfg.hasGhResolved = true;
      for (const [name, r] of wtCfg.remotes) {
        const dest = cfg.remotes.get(name) ?? { urls: [], pushurls: [] };
        dest.urls.push(...r.urls);
        dest.pushurls.push(...r.pushurls);
        cfg.remotes.set(name, dest);
      }
    }
  }

  const remoteNames = [...cfg.remotes.keys()];
  const hasNonOrigin = remoteNames.some(r => r !== 'origin');

  if (isGitPush && !explicitRemoteName) {
    if (hasNonOrigin || cfg.remotePushDefault || cfg.hasBranchRemote) return { match: true };
  }

  if (isGh && (hasNonOrigin || cfg.hasGhResolved)) {
    if (remoteNames.length === 0) return { match: true };
    for (const r of cfg.remotes.values()) {
      if (r.urls.length === 0) return { match: true };
      for (const u of r.urls) {
        const res = evalRepoUrl(u, ownerLogin);
        if (!res.ok || res.match) return { match: true };
      }
    }
    return { match: false };
  }

  const targetName = explicitRemoteName ?? 'origin';
  const targetRem = cfg.remotes.get(targetName);
  if (!targetRem) return { match: true };

  let urls;
  if (isGh) urls = targetRem.urls;
  else if (isGitPush) urls = targetRem.pushurls.length > 0 ? targetRem.pushurls : targetRem.urls;
  else urls = [...targetRem.urls, ...targetRem.pushurls];

  if (urls.length === 0) return { match: true };
  for (const u of urls) {
    const res = evalRepoUrl(u, ownerLogin);
    if (!res.ok || res.match) return { match: true };
  }
  return { match: false };
}

// ------------------------------------------------------------ Step 4: mode analysis (assignments, disqualifiers, GH_REPO, GIT_CONFIG_GLOBAL)

function unquoteBashLiteral(raw) {
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    const body = raw.slice(1, -1);
    return body.includes("'") ? null : { kind: 'single', val: body };
  }
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    const body = raw.slice(1, -1);
    let out = '';
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '\\' && i + 1 < body.length) {
        const nxt = body[i + 1];
        if (nxt === '"' || nxt === '\\') {
          out += nxt;
          i++;
        } else if (nxt === '$' || nxt === '`') {
          return null;
        } else {
          out += '\\';
        }
      } else if (body[i] === '`') {
        return null;
      } else {
        out += body[i];
      }
    }
    return { kind: 'double', val: out };
  }
  if (/['"`]/.test(raw) || /\\[$`]/.test(raw)) return null;
  return { kind: 'unquoted', val: raw };
}

function unquotePsLiteral(raw) {
  if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
    const body = raw.slice(1, -1);
    return { kind: 'single', val: body.replaceAll("''", "'") };
  }
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    const body = raw.slice(1, -1);
    let out = '';
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '`') {
        if (i + 1 < body.length && body[i + 1] === '$') return null;
        if (i + 1 < body.length) {
          out += body[i + 1];
          i++;
        } else {
          return null;
        }
      } else if (body[i] === '"' && body[i + 1] === '"') {
        out += '"';
        i++;
      } else if (body[i] === '$' && body[i + 1] === '(') {
        return null;
      } else {
        out += body[i];
      }
    }
    return { kind: 'double', val: out };
  }
  return null;
}

function evalGitConfigRhs(rawRhs, bash, { fromEnvWrapper, expectedPath, homeDir, envHome, envUserProfile, homeTainted, userProfileTainted, isWin }) {
  if (typeof rawRhs !== 'string' || rawRhs === '') return false;
  const want = normComparePath(expectedPath, isWin);

  if (bash) {
    const uq = unquoteBashLiteral(rawRhs);
    if (!uq) return false;
    if (uq.kind === 'single') {
      if (uq.val.includes('$') || uq.val.startsWith('~')) return false;
      return normComparePath(uq.val, isWin) === want;
    }
    if (uq.val.startsWith('$HOME/') || uq.val.startsWith('$HOME\\')) {
      const rest = uq.val.slice('$HOME'.length);
      if (rest.includes('$') || !envHome || !homeDir || homeTainted) return false;
      if (normComparePath(envHome, isWin) !== normComparePath(homeDir, isWin)) return false;
      return normComparePath(`${envHome}${rest}`, isWin) === want;
    }
    if (uq.kind === 'unquoted' && uq.val.startsWith('~/')) {
      if (fromEnvWrapper) return false;
      const rest = uq.val.slice(1);
      if (rest.includes('$') || !envHome || !homeDir || homeTainted) return false;
      if (normComparePath(envHome, isWin) !== normComparePath(homeDir, isWin)) return false;
      return normComparePath(`${envHome}${rest}`, isWin) === want;
    }
    if (uq.val.includes('$')) return false;
    return normComparePath(uq.val, isWin) === want;
  }

  const uq = unquotePsLiteral(rawRhs);
  if (!uq) return false;
  if (uq.kind === 'single') {
    if (uq.val.includes('$') || uq.val.startsWith('~')) return false;
    return normComparePath(uq.val, isWin) === want;
  }
  if (/^\$env:userprofile(?:[\\/])/i.test(uq.val)) {
    const rest = uq.val.slice('$env:userprofile'.length);
    if (rest.includes('$') || !envUserProfile || !homeDir || userProfileTainted) return false;
    if (normComparePath(envUserProfile, isWin) !== normComparePath(homeDir, isWin)) return false;
    return normComparePath(`${envUserProfile}${rest}`, isWin) === want;
  }
  if (/^\$home(?:[\\/])/i.test(uq.val)) {
    const rest = uq.val.slice('$home'.length);
    if (rest.includes('$') || !envHome || !homeDir || homeTainted) return false;
    if (normComparePath(envHome, isWin) !== normComparePath(homeDir, isWin)) return false;
    return normComparePath(`${envHome}${rest}`, isWin) === want;
  }
  if (uq.val.includes('$')) return false;
  return normComparePath(uq.val, isWin) === want;
}

function evalGhRepoRhs(rawRhs, bash) {
  if (typeof rawRhs !== 'string') return { ok: false };
  if (bash) {
    const uq = unquoteBashLiteral(rawRhs);
    if (!uq) return { ok: false };
    if (uq.kind !== 'single' && uq.val.includes('$')) return { ok: false };
    return { ok: true, val: uq.val };
  }
  if (rawRhs.toLowerCase() === '$null') return { ok: true, val: '' };
  if (/[\$%`]/.test(rawRhs)) return { ok: false };
  const uq = unquotePsLiteral(rawRhs);
  if (!uq) return { ok: false };
  return { ok: true, val: uq.val };
}

function splitAssign(tok, rawTok) {
  const eq = tok.indexOf('=');
  const rawEq = rawTok.indexOf('=');
  if (eq === -1 || rawEq === -1) return null;
  return {
    name: tok.slice(0, eq),
    val: tok.slice(eq + 1),
    rawRhs: rawTok.slice(rawEq + 1),
    escapedName: rawTok.slice(0, rawEq).includes('\\'),
  };
}

function parsePsEnvAssign(tokens, rawTokens) {
  let k = 0;
  while (k < tokens.length && isPsTypeCast(tokens[k])) k++;
  const tk = tokens[k];
  if (tk === undefined) return null;
  const c0 = tk.charCodeAt(0);
  if (c0 !== 36 && c0 !== 91) return null;
  const rk = rawTokens[k] ?? '';
  if (/^['"]/.test(rk)) return null;
  let hasInlineCast = false;
  let lhs = tk;
  if (c0 === 91) {
    const after = scanBalancedBrackets(tk, 0);
    if (after <= 0 || tk[after] !== '$') return null;
    hasInlineCast = true;
    lhs = tk.slice(after);
  }
  const hasTypeCast = k > 0 || hasInlineCast;
  const lowerLhs = lhs.toLowerCase();
  let varName = '';
  let rest = '';
  if (lowerLhs.startsWith('$env:')) {
    const eq0 = lhs.indexOf('=', 5);
    if (eq0 !== -1) {
      const opStart = eq0 > 5 && lhs[eq0 - 1] === '+' ? eq0 - 1 : eq0;
      varName = lhs.slice(5, opStart);
      rest = lhs.slice(opStart);
    } else {
      varName = lhs.slice(5);
    }
    if (!/^[A-Za-z0-9_]+$/.test(varName)) return null;
  } else if (lowerLhs.startsWith('${env:')) {
    const closeBrace = lhs.indexOf('}', 6);
    if (closeBrace <= 6) return null;
    varName = lhs.slice(6, closeBrace);
    rest = lhs.slice(closeBrace + 1);
  } else {
    return null;
  }
  if (!varName) return null;
  const tainted = hasTypeCast;
  if (rest === '') {
    const op = tokens[k + 1];
    if (op === '=' || op === '+=') {
      const isPlusEq = op === '+=';
      const r1 = rawTokens[k + 1] ?? op;
      if (r1.length > op.length) {
        return { varName, rawRhs: r1.slice(op.length), exactAllowed: tokens.length === k + 2 && !tainted && !isPlusEq, taintedAssign: tainted || isPlusEq };
      }
      return { varName, rawRhs: rawTokens[k + 2] ?? '', exactAllowed: tokens.length === k + 3 && rawTokens[k + 2] !== undefined && !tainted && !isPlusEq, taintedAssign: tainted || isPlusEq };
    }
    if (op?.startsWith('=') || op?.startsWith('+=')) {
      const isPlusEq = op.startsWith('+=');
      const opLen = isPlusEq ? 2 : 1;
      if (op.length > opLen) {
        return { varName, rawRhs: (rawTokens[k + 1] ?? '').slice(opLen), exactAllowed: tokens.length === k + 2 && !tainted && !isPlusEq, taintedAssign: tainted || isPlusEq };
      }
    }
    return null;
  }
  const isPlusEq = rest.startsWith('+=');
  const opStr = isPlusEq ? '+=' : '=';
  if (!rest.startsWith(opStr)) return null;
  const rawOp = rk.indexOf(opStr);
  if (rest === opStr) {
    if (rawOp !== -1 && rawOp + opStr.length < rk.length) {
      return { varName, rawRhs: rk.slice(rawOp + opStr.length), exactAllowed: tokens.length === k + 1 && !tainted && !isPlusEq, taintedAssign: tainted || isPlusEq };
    }
    return { varName, rawRhs: rawTokens[k + 1] ?? '', exactAllowed: tokens.length === k + 2 && rawTokens[k + 1] !== undefined && !tainted && !isPlusEq, taintedAssign: tainted || isPlusEq };
  }
  return { varName, rawRhs: rawOp === -1 ? '' : rk.slice(rawOp + opStr.length), exactAllowed: tokens.length === k + 1 && !tainted && !isPlusEq, taintedAssign: tainted || isPlusEq };
}

const GUARDED_ENV_NAMES = new Set([
  'GIT_CONFIG_GLOBAL', 'GIT_TERMINAL_PROMPT', 'GH_REPO', 'HOME', 'USERPROFILE',
  'GIT_DIR', 'GIT_CONFIG', 'GIT_COMMON_DIR', 'GIT_CONFIG_SYSTEM',
  'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_ASKPASS', 'SSH_ASKPASS',
]);

function findLastUnquotedPsEqInTok(rawTok) {
  let inSq = false;
  let inDq = false;
  let inVarBrace = false;
  let tokIdx = 0;
  let lastEqOff = -1;
  let ri = 0;
  const rn = rawTok.length;
  while (ri < rn) {
    const ch = rawTok[ri];
    if (inSq) {
      if (ch === "'") {
        if (rawTok[ri + 1] === "'") {
          tokIdx++;
          ri += 2;
        } else {
          inSq = false;
          ri++;
        }
      } else {
        tokIdx++;
        ri++;
      }
      continue;
    }
    if (inDq) {
      if (ch === '`') {
        if (rawTok[ri + 1] === '\n') {
          tokIdx++;
          ri += 2;
        } else if (rawTok[ri + 1] === '\r' && rawTok[ri + 2] === '\n') {
          tokIdx++;
          ri += 3;
        } else if (ri + 1 < rn) {
          tokIdx++;
          ri += 2;
        } else {
          tokIdx++;
          ri++;
        }
      } else if (ch === '"') {
        if (rawTok[ri + 1] === '"') {
          tokIdx++;
          ri += 2;
        } else {
          inDq = false;
          ri++;
        }
      } else {
        tokIdx++;
        ri++;
      }
      continue;
    }
    if (ch === '`' && ri + 1 < rn) {
      tokIdx++;
      ri += 2;
      continue;
    }
    if (ch === "'") {
      inSq = true;
      ri++;
      continue;
    }
    if (ch === '"') {
      inDq = true;
      ri++;
      continue;
    }
    if (!inVarBrace && ch === '$' && rawTok[ri + 1] === '{') {
      inVarBrace = true;
      tokIdx += 2;
      ri += 2;
      continue;
    }
    if (inVarBrace && ch === '}') {
      inVarBrace = false;
      tokIdx++;
      ri++;
      continue;
    }
    if (!inVarBrace && ch === '=') lastEqOff = tokIdx;
    tokIdx++;
    ri++;
  }
  return lastEqOff;
}

function collectSegmentPsEnvAssigns(tokens, rawTokens) {
  let start = 0;
  while (start < tokens.length) {
    const rn = scanLeadingRedir(tokens, start);
    if (rn <= start) break;
    start = rn;
  }
  if (start >= tokens.length) return [];
  if (/^['"]/.test(rawTokens[start] ?? '')) return [];
  if (!isPsVarPrefix(tokens[start]) && !isPsTypeCast(tokens[start])) return [];
  let lastEqTok = -1;
  let lastEqOff = -1;
  for (let m = start; m < tokens.length; m++) {
    const rt = rawTokens[m];
    if (!rt || /^['"]/.test(rt) || !rt.includes('=')) continue;
    const eqOff = findLastUnquotedPsEqInTok(rt);
    if (eqOff !== -1) {
      lastEqTok = m;
      lastEqOff = eqOff;
    }
  }
  if (lastEqTok === -1) return [];
  const found = [];
  for (let m = start; m <= lastEqTok; m++) {
    if (/^['"]/.test(rawTokens[m] ?? '')) continue;
    const tok = tokens[m];
    if (!tok.includes('$')) continue;
    const nextTok = tokens[m + 1];
    const nextIsEq = nextTok !== undefined && (nextTok.startsWith('=') || nextTok.startsWith('+='));
    const nextIsComma = nextTok !== undefined && nextTok.startsWith(',');
    const lower = tok.toLowerCase();
    let noCloseBrace = false;
    let p = lower.indexOf('$');
    while (p !== -1) {
      let varName = '';
      let end = -1;
      if (lower.startsWith('$env:', p)) {
        let q = p + 5;
        while (q < tok.length) {
          const cc = tok.charCodeAt(q);
          const isWord = (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || (cc >= 48 && cc <= 57) || cc === 95;
          if (!isWord) break;
          q++;
        }
        if (q > p + 5) {
          varName = tok.slice(p + 5, q);
          end = q;
        }
      } else if (!noCloseBrace && lower.startsWith('${env:', p)) {
        const cb = tok.indexOf('}', p + 6);
        if (cb === -1) {
          noCloseBrace = true;
        } else if (cb > p + 6) {
          varName = tok.slice(p + 6, cb);
          end = cb + 1;
        }
      }
      if (varName) {
        const beforeLastEq = m < lastEqTok || (m === lastEqTok && end <= lastEqOff);
        const isTarget = beforeLastEq && (
          tok[end] === '=' ||
          tok.startsWith('+=', end) ||
          (end === tok.length && nextIsEq) ||
          tok[end] === ',' ||
          (end === tok.length && nextIsComma)
        );
        if (isTarget) found.push(varName);
        p = lower.indexOf('$', end);
      } else {
        p = lower.indexOf('$', p + 1);
      }
    }
  }
  return found;
}

/**
 * Analyze a single shell mode linearly, computing per-segment state for
 * `GIT_CONFIG_GLOBAL`, `GH_REPO`, `GIT_DIR` / `GIT_CONFIG*`, askpass/system overrides, and `cd`/`env -S`.
 */
function analyzeMode(modeInfo, bash, { env, platform, expectedGitconfig, homeDir, hasOverrideWord }) {
  const isWin = platform === 'win32';
  const envHome = getEnvVar(env, 'HOME', isWin);
  const envUserProfile = getEnvVar(env, 'USERPROFILE', isWin);
  const envGitConfigGlobal = getEnvVar(env, 'GIT_CONFIG_GLOBAL', isWin);
  const envGitTerminalPrompt = getEnvVar(env, 'GIT_TERMINAL_PROMPT', isWin);
  const envGitConfigCount = getEnvVar(env, 'GIT_CONFIG_COUNT', isWin);
  const envGitConfigParams = getEnvVar(env, 'GIT_CONFIG_PARAMETERS', isWin);
  const envGitConfigSystem = getEnvVar(env, 'GIT_CONFIG_SYSTEM', isWin);
  const envGitAskPass = getEnvVar(env, 'GIT_ASKPASS', isWin);
  const envSshAskPass = getEnvVar(env, 'SSH_ASKPASS', isWin);
  const envGitDir = getEnvVar(env, 'GIT_DIR', isWin);
  const envGitConfig = getEnvVar(env, 'GIT_CONFIG', isWin);
  const envGitCommonDir = getEnvVar(env, 'GIT_COMMON_DIR', isWin);
  const envGhRepo = getEnvVar(env, 'GH_REPO', isWin);

  const envSyntaxDisqualified = modeInfo.hasExpandableHereStringWithDollar || modeInfo.hasEnvBraced || modeInfo.hasDotNetEnv;
  const globalModeDisqualified =
    envSyntaxDisqualified ||
    modeInfo.hasSubexprInDoubleQuotes ||
    (!bash && modeInfo.hasPsSubexpr);

  const exportsAllowed = !globalModeDisqualified && !modeInfo.hasNonSemiSep && !modeInfo.hasControlKeyword && !modeInfo.hasBashSubst;
  const envVarAllowed = !globalModeDisqualified && !modeInfo.hasEnclosingOrPipeOrBg && !modeInfo.hasBashSubst;
  // The environment's gitconfig also holds in a pipe, subshell, block,
  // background or substitution when no word in the text could override it.
  // Assignments in the text never gain from this: each one is such a word.
  const trustsEnvGitConfig = envVarAllowed || (!envSyntaxDisqualified && !hasOverrideWord);

  let curExportGitConfigOk = false;
  let gitConfigGlobalExported = envGitConfigGlobal !== undefined;
  let unexportedNonExpectedGitConfig = false;
  let curExportNonExpectedGitConfig = Boolean(
    envGitConfigGlobal &&
    (!expectedGitconfig || normComparePath(envGitConfigGlobal, isWin) !== normComparePath(expectedGitconfig, isWin)),
  );
  let lastGitConfigAssignSegIdx = -1;
  let lastGhRepoAssignSegIdx = -1;
  let gitConfigDisqualified = (globalModeDisqualified && !trustsEnvGitConfig) || (envGitTerminalPrompt !== undefined && envGitTerminalPrompt !== '0');
  let envGitConfigOk = trustsEnvGitConfig && Boolean(expectedGitconfig && envGitConfigGlobal && normComparePath(envGitConfigGlobal, isWin) === normComparePath(expectedGitconfig, isWin));

  let curGhRepo = envGhRepo ?? '';
  let ghRepoTainted = globalModeDisqualified || (!envVarAllowed && Boolean(envGhRepo));
  let gitDirTainted = Boolean(envGitDir);
  let gitConfigTainted = Boolean(envGitConfig);
  let gitCommonDirTainted = Boolean(envGitCommonDir);
  let gitConfigSystemTainted = Boolean(envGitConfigSystem !== undefined && envGitConfigSystem !== '');
  let gitConfigCountTainted = Boolean(
    (envGitConfigCount !== undefined && envGitConfigCount !== '') ||
    (envGitConfigParams !== undefined && envGitConfigParams !== '') ||
    (!bash && (modeInfo.hasDotNetEnv || modeInfo.hasEnvBraced)),
  );
  let askpassTainted = Boolean((envGitAskPass !== undefined && envGitAskPass !== '') || (envSshAskPass !== undefined && envSshAskPass !== ''));
  let homeTainted = globalModeDisqualified;
  let userProfileTainted = globalModeDisqualified;
  let sawCd = false;
  let sawEnvSplitBefore = false;

  const isNameMatch = (a, target) => (isWin || !bash ? a.toUpperCase() === target : a === target);
  const isGuardedName = name => (isWin || !bash ? GUARDED_ENV_NAMES.has(name.toUpperCase()) : GUARDED_ENV_NAMES.has(name));

  const applyUnset = name => {
    if (isNameMatch(name, 'GIT_CONFIG_GLOBAL')) {
      curExportGitConfigOk = false;
      envGitConfigOk = false;
      curExportNonExpectedGitConfig = false;
      gitConfigGlobalExported = false;
      unexportedNonExpectedGitConfig = false;
      lastGitConfigAssignSegIdx = -1;
    } else if (isNameMatch(name, 'GIT_TERMINAL_PROMPT')) {
      curExportGitConfigOk = false;
      envGitConfigOk = false;
    }
    if (isNameMatch(name, 'GH_REPO')) {
      curGhRepo = '';
      ghRepoTainted = true;
      lastGhRepoAssignSegIdx = -1;
    }
    if (isNameMatch(name, 'HOME')) homeTainted = true;
    if (isNameMatch(name, 'USERPROFILE')) userProfileTainted = true;
    if (isNameMatch(name, 'GIT_DIR')) gitDirTainted = false;
    if (isNameMatch(name, 'GIT_CONFIG')) gitConfigTainted = false;
    if (isNameMatch(name, 'GIT_COMMON_DIR')) gitCommonDirTainted = false;
    if (isNameMatch(name, 'GIT_CONFIG_SYSTEM')) gitConfigSystemTainted = true;
    if (isNameMatch(name, 'GIT_CONFIG_COUNT') || isNameMatch(name, 'GIT_CONFIG_PARAMETERS')) gitConfigCountTainted = true;
    if (isNameMatch(name, 'GIT_ASKPASS') || isNameMatch(name, 'SSH_ASKPASS')) askpassTainted = true;
  };

  const applyExportOrSet = (name, rawRhs, exactAllowed, segIdx, taintedAssign = false) => {
    if (isNameMatch(name, 'GIT_CONFIG_GLOBAL')) {
      if (bash) gitConfigGlobalExported = true;
      unexportedNonExpectedGitConfig = false;
      if ((!bash && rawRhs === '') || (bash && rawRhs === '$' && modeInfo.hasBashSubst)) {
        gitConfigCountTainted = true;
      }
      if (taintedAssign) {
        curExportGitConfigOk = false;
        envGitConfigOk = false;
        lastGitConfigAssignSegIdx = -1;
        curExportNonExpectedGitConfig = true;
      } else if (exactAllowed && exportsAllowed && !gitConfigDisqualified && expectedGitconfig) {
        curExportGitConfigOk = evalGitConfigRhs(rawRhs, bash, {
          fromEnvWrapper: false, expectedPath: expectedGitconfig, homeDir, envHome, envUserProfile, homeTainted, userProfileTainted, isWin,
        });
        if (curExportGitConfigOk) {
          curExportNonExpectedGitConfig = false;
          lastGitConfigAssignSegIdx = segIdx;
        } else {
          envGitConfigOk = false;
          lastGitConfigAssignSegIdx = -1;
          curExportNonExpectedGitConfig = rawRhs !== '' && rawRhs !== "''" && rawRhs !== '""' && (bash || rawRhs.toLowerCase() !== '$null');
        }
      } else {
        curExportGitConfigOk = false;
        envGitConfigOk = false;
        lastGitConfigAssignSegIdx = -1;
        curExportNonExpectedGitConfig = rawRhs !== '' && rawRhs !== "''" && rawRhs !== '""' && (bash || rawRhs.toLowerCase() !== '$null');
      }
    } else if (isNameMatch(name, 'GH_REPO')) {
      if (exactAllowed && exportsAllowed && !globalModeDisqualified) {
        const r = evalGhRepoRhs(rawRhs, bash);
        if (r.ok) {
          curGhRepo = r.val;
          ghRepoTainted = false;
          lastGhRepoAssignSegIdx = r.val !== '' ? segIdx : -1;
        } else {
          ghRepoTainted = true;
          lastGhRepoAssignSegIdx = -1;
        }
      } else {
        ghRepoTainted = true;
        lastGhRepoAssignSegIdx = -1;
      }
    } else if (isNameMatch(name, 'HOME')) {
      homeTainted = true;
    } else if (isNameMatch(name, 'USERPROFILE')) {
      userProfileTainted = true;
    } else if (isNameMatch(name, 'GIT_CONFIG_COUNT') || isNameMatch(name, 'GIT_CONFIG_PARAMETERS')) {
      gitConfigCountTainted = true;
    } else if (isNameMatch(name, 'GIT_TERMINAL_PROMPT')) {
      if (!exactAllowed || (rawRhs !== "'0'" && rawRhs !== '"0"' && rawRhs !== '0')) {
        curExportGitConfigOk = false;
        envGitConfigOk = false;
        gitConfigDisqualified = true;
      }
    } else if (isNameMatch(name, 'GIT_ASKPASS') || isNameMatch(name, 'SSH_ASKPASS')) {
      askpassTainted = true;
    } else if (isNameMatch(name, 'GIT_CONFIG_SYSTEM')) {
      gitConfigSystemTainted = true;
    } else if (isNameMatch(name, 'GIT_DIR')) {
      gitDirTainted = true;
    } else if (isNameMatch(name, 'GIT_CONFIG')) {
      gitConfigTainted = true;
    } else if (isNameMatch(name, 'GIT_COMMON_DIR')) {
      gitCommonDirTainted = true;
    }
  };

  const segStates = [];
  let hasAnyModeGitAssign = false;
  let hasAnyModeGhRepo = false;
  for (let idx = 0; idx < modeInfo.segments.length; idx++) {
    const seg = modeInfo.segments[idx];
    const { tokens, rawTokens } = seg;
    const at = seg.at ?? programAt(tokens);
    const prog = seg.prog ?? (at < tokens.length ? programName(tokens[at]) : '');
    let segSawDisqualifier = false;

    if (prog === 'cmd' && tokens.slice(at + 1).some(t => /^\/[cd](?:$|:)/i.test(t))) {
      gitConfigDisqualified = true;
      ghRepoTainted = true;
      homeTainted = true;
      userProfileTainted = true;
      segSawDisqualifier = true;
    }

    if (!bash) {
      if (PS_ENV_ITEM_CMDS.has(prog) && tokens.slice(at + 1).some(t => /(?:^|[^A-Za-z0-9_])env:/i.test(t))) {
        gitConfigDisqualified = true;
        gitConfigCountTainted = true;
        ghRepoTainted = true;
        homeTainted = true;
        userProfileTainted = true;
        segSawDisqualifier = true;
      }
      if (PS_VAR_CMDS.has(prog) && tokens.slice(at + 1).some(t => /^\$?(?:home|userprofile|git_config_global|gh_repo|git_dir|git_config|git_common_dir|git_config_system|git_config_count|git_config_parameters|git_askpass|ssh_askpass)$/i.test(t))) {
        gitConfigDisqualified = true;
        ghRepoTainted = true;
        homeTainted = true;
        userProfileTainted = true;
        segSawDisqualifier = true;
      }
    }

    if (bash && prog === 'unset') {
      for (const arg of tokens.slice(at + 1)) {
        if (!arg.startsWith('-')) {
          applyUnset(arg);
          if (isGuardedName(arg)) segSawDisqualifier = true;
        }
      }
    }

    if (bash && (prog === 'export' || prog === 'declare' || prog === 'typeset' || prog === 'readonly')) {
      const args = tokens.slice(at + 1);
      const hasFlag = args.some(a => a.startsWith('-') || a.startsWith('+'));
      const isExactExport = prog === 'export' && tokens.length === 2 && !hasFlag && ASSIGNMENT.test(tokens[1]);
      if (isExactExport) {
        const asg = splitAssign(tokens[1], rawTokens[1]);
        if (asg) {
          applyExportOrSet(asg.name, asg.rawRhs, !asg.escapedName, idx);
          if (isGuardedName(asg.name)) segSawDisqualifier = true;
        }
      } else {
        for (const a of args) {
          if (a.startsWith('-') || a.startsWith('+')) continue;
          const eqPos = a.indexOf('=');
          const name = eqPos !== -1 ? a.slice(0, eqPos) : a;
          const rhs = eqPos !== -1 ? a.slice(eqPos + 1) : '';
          if (eqPos === -1 && isNameMatch(name, 'GIT_CONFIG_GLOBAL')) {
            gitConfigGlobalExported = true;
            curExportGitConfigOk = false;
            envGitConfigOk = false;
            lastGitConfigAssignSegIdx = -1;
            if (unexportedNonExpectedGitConfig) curExportNonExpectedGitConfig = true;
            unexportedNonExpectedGitConfig = false;
          } else {
            applyExportOrSet(name, rhs, false, idx);
          }
          if (isGuardedName(name)) segSawDisqualifier = true;
        }
        if (hasFlag && args.some(a => isNameMatch(a.split('=')[0], 'GIT_CONFIG_GLOBAL'))) {
          curExportGitConfigOk = false;
          envGitConfigOk = false;
          gitConfigDisqualified = true;
          segSawDisqualifier = true;
        }
        if (hasFlag && args.some(a => isNameMatch(a.split('=')[0], 'HOME'))) {
          homeTainted = true;
          segSawDisqualifier = true;
        }
        if (hasFlag && args.some(a => isNameMatch(a.split('=')[0], 'GH_REPO'))) {
          ghRepoTainted = true;
          segSawDisqualifier = true;
        }
      }
    }

    const psEnvAssign = !bash ? parsePsEnvAssign(tokens, rawTokens) : null;
    const isLiteralPsEnvAssign = Boolean(psEnvAssign?.exactAllowed && (/^['"]/.test(psEnvAssign.rawRhs) || psEnvAssign.rawRhs.toLowerCase() === '$null'));
    if (psEnvAssign) {
      applyExportOrSet(psEnvAssign.varName, psEnvAssign.rawRhs, isLiteralPsEnvAssign, idx, psEnvAssign.taintedAssign);
      if (isGuardedName(psEnvAssign.varName)) segSawDisqualifier = true;
    }
    if (!bash && !isLiteralPsEnvAssign && tokens.length > 0) {
      for (const v of collectSegmentPsEnvAssigns(tokens, rawTokens)) {
        applyExportOrSet(v, '', false, idx, true);
        if (isGuardedName(v)) segSawDisqualifier = true;
      }
    }

    // Inspect inline assignments and `env` wrappers in execution order on THIS segment
    const segEnvDirs = [];
    let segEnvCleared = false;
    let segEnvClearedGhRepo = false;
    const segEnvUnsets = [];
    let segSplitOrUnknown = null;
    let inlineGitConfigLast = null;
    let inlineGhRepoLast = null;
    let inlineOverridesCount = false;
    let inlineOverridesAskpass = false;
    let inlineOverridesSystem = false;
    let inlineOverridesGitDir = false;
    let inlineTaintsHome = false;

    const recordInlineAssign = (tok, rawTok, fromEnvWrapper) => {
      const asg = splitAssign(tok, rawTok);
      if (!asg) return;
      if (isGuardedName(asg.name)) segSawDisqualifier = true;
      if (isNameMatch(asg.name, 'GIT_CONFIG_GLOBAL')) inlineGitConfigLast = { rawRhs: asg.rawRhs, fromEnvWrapper, escapedName: asg.escapedName };
      else if (isNameMatch(asg.name, 'GH_REPO')) inlineGhRepoLast = asg.escapedName && !fromEnvWrapper ? null : asg.rawRhs;
      else if (isNameMatch(asg.name, 'GIT_CONFIG_COUNT') || isNameMatch(asg.name, 'GIT_CONFIG_PARAMETERS')) inlineOverridesCount = true;
      else if (isNameMatch(asg.name, 'GIT_TERMINAL_PROMPT') && asg.val !== '0') inlineOverridesCount = true;
      else if (isNameMatch(asg.name, 'GIT_ASKPASS') || isNameMatch(asg.name, 'SSH_ASKPASS')) inlineOverridesAskpass = true;
      else if (isNameMatch(asg.name, 'GIT_CONFIG_SYSTEM')) inlineOverridesSystem = true;
      else if (isNameMatch(asg.name, 'GIT_DIR') || isNameMatch(asg.name, 'GIT_CONFIG') || isNameMatch(asg.name, 'GIT_COMMON_DIR')) inlineOverridesGitDir = true;
      else if (isNameMatch(asg.name, 'HOME') || isNameMatch(asg.name, 'USERPROFILE')) inlineTaintsHome = true;
    };

    let j = 0;
    while (j < at) {
      const t = tokens[j];
      const rt = rawTokens[j];
      const redirNext = scanLeadingRedir(tokens, j);
      if (redirNext > j) {
        j = redirNext;
        continue;
      }
      if (ASSIGNMENT.test(t)) {
        recordInlineAssign(t, rt, false);
        j++;
      } else if (base(t) === 'time') {
        const tw = scanTimeWrapper(tokens, j);
        if (tw.unknownFlag) {
          segSplitOrUnknown = inspectWrapperUnknown(tokens, j);
          break;
        }
        j = tw.next;
      } else if (t.length >= 3 && ENV_BIN.test(base(t))) {
        const probe = inspectEnvSplitOrUnknown(tokens, j);
        if (probe) {
          segSplitOrUnknown = probe;
          break;
        }
        const ev = scanEnvWrapper(tokens, j);
        for (const op of ev.ops) {
          if (op.type === 'dir') {
            segEnvDirs.push(op.val);
          } else if (op.type === 'clear') {
            segEnvCleared = true;
            segEnvClearedGhRepo = true;
            segSawDisqualifier = true;
            inlineGitConfigLast = null;
            inlineGhRepoLast = null;
          } else if (op.type === 'unset') {
            segEnvUnsets.push(op.val);
            if (isGuardedName(op.val)) segSawDisqualifier = true;
            if (isNameMatch(op.val, 'GIT_CONFIG_GLOBAL') || isNameMatch(op.val, 'GIT_TERMINAL_PROMPT')) {
              inlineGitConfigLast = null;
            }
            if (isNameMatch(op.val, 'GH_REPO')) {
              segEnvClearedGhRepo = true;
              inlineGhRepoLast = null;
            }
          } else if (op.type === 'inline') {
            recordInlineAssign(tokens[op.idx], rawTokens[op.idx], true);
          }
        }
        j = ev.next;
      } else if (WRAPPERS.has(t)) {
        j++;
      } else {
        const psNext = scanPsAssign(tokens, j);
        if (psNext > j) {
          j = psNext;
          continue;
        }
        if (TIMEOUT_BIN.test(base(t))) {
          const tw = scanTimeoutWrapper(tokens, j);
          if (tw.unknownFlag) {
            segSplitOrUnknown = inspectWrapperUnknown(tokens, j);
            break;
          }
          j = tw.next;
        } else if (t.length >= 4 && MISE.test(base(t))) {
          const mw = scanMiseWrapper(tokens, j);
          if (!mw.matched || mw.unknownFlag) {
            segSplitOrUnknown = inspectWrapperUnknown(tokens, j);
            break;
          }
          segEnvDirs.push(...mw.dirs);
          j = mw.next;
        } else if (t.length >= 3 && NPX.test(base(t))) {
          j++;
          while (tokens[j]?.startsWith('-')) j += tokens[j] === '-p' || tokens[j] === '--package' ? 2 : 1;
        } else {
          break;
        }
      }
    }
    if (!segSplitOrUnknown && at < tokens.length && (prog === 'env' || prog === 'time' || prog === 'timeout' || prog === 'mise')) {
      segSplitOrUnknown = inspectWrapperUnknown(tokens, at);
    }

    const isStandaloneAssign = at === tokens.length && tokens.every(t => ASSIGNMENT.test(t));
    if (bash && isStandaloneAssign) {
      for (let ti = 0; ti < tokens.length; ti++) {
        const asg = splitAssign(tokens[ti], rawTokens[ti]);
        if (!asg) continue;
        if (isGuardedName(asg.name)) segSawDisqualifier = true;
        if (isNameMatch(asg.name, 'GIT_CONFIG_GLOBAL')) {
          curExportGitConfigOk = false;
          envGitConfigOk = false;
          lastGitConfigAssignSegIdx = -1;
          if (asg.val.includes('$') && modeInfo.hasBashSubst) gitConfigCountTainted = true;
          const isNonExpected = asg.val !== '' && (!expectedGitconfig || normComparePath(asg.val, isWin) !== normComparePath(expectedGitconfig, isWin));
          if (gitConfigGlobalExported) {
            curExportNonExpectedGitConfig = isNonExpected;
          } else {
            unexportedNonExpectedGitConfig = isNonExpected;
          }
        } else if (isNameMatch(asg.name, 'GH_REPO')) {
          if (curGhRepo) ghRepoTainted = true;
          curGhRepo = '';
          lastGhRepoAssignSegIdx = -1;
        } else if (isNameMatch(asg.name, 'GIT_TERMINAL_PROMPT') && asg.val !== '0') {
          curExportGitConfigOk = false;
          envGitConfigOk = false;
          gitConfigDisqualified = true;
        } else if (isNameMatch(asg.name, 'HOME')) homeTainted = true;
        else if (isNameMatch(asg.name, 'USERPROFILE')) userProfileTainted = true;
        else if (isNameMatch(asg.name, 'GIT_CONFIG_COUNT') || isNameMatch(asg.name, 'GIT_CONFIG_PARAMETERS')) gitConfigCountTainted = true;
        else if (isNameMatch(asg.name, 'GIT_ASKPASS') || isNameMatch(asg.name, 'SSH_ASKPASS')) askpassTainted = true;
        else if (isNameMatch(asg.name, 'GIT_CONFIG_SYSTEM')) gitConfigSystemTainted = true;
        else if (isNameMatch(asg.name, 'GIT_DIR')) gitDirTainted = true;
        else if (isNameMatch(asg.name, 'GIT_CONFIG')) gitConfigTainted = true;
        else if (isNameMatch(asg.name, 'GIT_COMMON_DIR')) gitCommonDirTainted = true;
      }
    }

    const envUnsetGitConfig = segEnvUnsets.length > 0 && segEnvUnsets.some(u => isNameMatch(u, 'GIT_CONFIG_GLOBAL') || isNameMatch(u, 'GIT_TERMINAL_PROMPT'));
    const envUnsetHome = segEnvUnsets.length > 0 && segEnvUnsets.some(u => isNameMatch(u, 'HOME'));
    const envUnsetUp = segEnvUnsets.length > 0 && segEnvUnsets.some(u => isNameMatch(u, 'USERPROFILE'));

    const envDisqualifiesGitConfig = segEnvCleared || envUnsetGitConfig;
    const anyGitConfigOverride =
      gitConfigCountTainted ||
      inlineOverridesCount ||
      askpassTainted ||
      inlineOverridesAskpass ||
      gitConfigSystemTainted ||
      inlineOverridesSystem ||
      gitConfigDisqualified;

    let inlineGitConfigOk = false;
    if (
      bash &&
      inlineGitConfigLast &&
      !(inlineGitConfigLast.escapedName && !inlineGitConfigLast.fromEnvWrapper) &&
      expectedGitconfig &&
      !anyGitConfigOverride &&
      !envDisqualifiesGitConfig
    ) {
      inlineGitConfigOk = evalGitConfigRhs(inlineGitConfigLast.rawRhs, true, {
        fromEnvWrapper: inlineGitConfigLast.fromEnvWrapper,
        expectedPath: expectedGitconfig,
        homeDir,
        envHome,
        envUserProfile,
        homeTainted: homeTainted || inlineTaintsHome || envUnsetHome,
        userProfileTainted: userProfileTainted || inlineTaintsHome || envUnsetUp,
        isWin,
      });
    }

    const baseGitConfigOk =
      !anyGitConfigOverride &&
      !envDisqualifiesGitConfig &&
      (curExportGitConfigOk || envGitConfigOk) &&
      !inlineGitConfigLast;

    let inlineNonExpectedGitConfig = false;
    if (inlineGitConfigLast !== null && !inlineGitConfigOk) {
      const r = inlineGitConfigLast.rawRhs;
      if (r !== '' && r !== "''" && r !== '""') {
        const matchesExpectedInBashForm = !bash && expectedGitconfig && evalGitConfigRhs(r, true, {
          fromEnvWrapper: inlineGitConfigLast.fromEnvWrapper,
          expectedPath: expectedGitconfig,
          homeDir,
          envHome,
          envUserProfile,
          homeTainted: homeTainted || inlineTaintsHome || envUnsetHome,
          userProfileTainted: userProfileTainted || inlineTaintsHome || envUnsetUp,
          isWin,
        });
        if (!matchesExpectedInBashForm) inlineNonExpectedGitConfig = true;
      }
    }
    const envConfigInjectionActive =
      gitConfigCountTainted ||
      inlineOverridesCount ||
      gitConfigSystemTainted ||
      inlineOverridesSystem ||
      inlineNonExpectedGitConfig ||
      (!inlineGitConfigLast && !segEnvCleared && !envUnsetGitConfig && curExportNonExpectedGitConfig);

    let effectiveGhRepo = segEnvClearedGhRepo ? '' : curGhRepo;
    let effectiveGhRepoTainted = segEnvClearedGhRepo ? false : ghRepoTainted;
    let usedModeInlineGhRepo = false;
    if (bash && inlineGhRepoLast !== null) {
      const r = evalGhRepoRhs(inlineGhRepoLast, true);
      if (r.ok) {
        effectiveGhRepo = r.val;
        effectiveGhRepoTainted = false;
        if (r.val !== '') usedModeInlineGhRepo = true;
      } else {
        effectiveGhRepoTainted = true;
      }
    }

    const anyGitDirOrConfigTainted =
      gitDirTainted || gitConfigTainted || gitCommonDirTainted || gitConfigSystemTainted || inlineOverridesGitDir || inlineOverridesSystem;

    const gitConfigAssignSegIdx = inlineGitConfigOk
      ? idx
      : (baseGitConfigOk && curExportGitConfigOk && !envGitConfigOk ? lastGitConfigAssignSegIdx : -1);
    const ghRepoAssignSegIdx = usedModeInlineGhRepo
      ? idx
      : (!effectiveGhRepoTainted && effectiveGhRepo !== '' && effectiveGhRepo !== (envGhRepo ?? '') ? lastGhRepoAssignSegIdx : -1);

    const stUsedModeAssign = inlineGitConfigOk || (baseGitConfigOk && curExportGitConfigOk && !envGitConfigOk);
    const stUsedModeGhRepo = usedModeInlineGhRepo || (effectiveGhRepo !== '' && effectiveGhRepo !== (envGhRepo ?? ''));
    if (stUsedModeAssign) hasAnyModeGitAssign = true;
    if (stUsedModeGhRepo) hasAnyModeGhRepo = true;

    segStates.push({
      tokens,
      rawTokens,
      tokenOffsets: seg.tokenOffsets,
      at,
      prog,
      startsWithAssign: (tokens[0] !== undefined && tokens[0].includes('=') && ASSIGNMENT.test(tokens[0])) || isLiteralPsEnvAssign,
      segSawDisqualifier,
      segSplitOrUnknown,
      segEnvDirs,
      sawCdBefore: sawCd,
      sawEnvSplitBefore,
      gitConfigSatisfied: inlineGitConfigOk || baseGitConfigOk,
      usedModeAssign: stUsedModeAssign,
      usedModeInlineGitConfig: inlineGitConfigOk,
      gitConfigAssignSegIdx,
      gitConfigOverrideInSeg: anyGitConfigOverride,
      gitCountOrParamsTainted: gitConfigCountTainted || inlineOverridesCount || gitConfigSystemTainted || inlineOverridesSystem,
      envConfigInjectionActive,
      gitDirTainted: anyGitDirOrConfigTainted,
      effectiveGhRepo,
      effectiveGhRepoTainted,
      usedModeGhRepo: stUsedModeGhRepo,
      usedModeInlineGhRepo,
      ghRepoAssignSegIdx,
    });

    if (CD_PROGRAMS.has(prog)) sawCd = true;
    if (segSplitOrUnknown?.type === 'env-split') sawEnvSplitBefore = true;
  }

  segStates.hasAnyModeGitAssign = hasAnyModeGitAssign;
  segStates.hasAnyModeGhRepo = hasAnyModeGhRepo;
  return segStates;
}

// ------------------------------------------------------------ scope & decision helpers

function checkGhOwnerScope(ghInfo, segState, { ownerLogin, cwd, platform, scopeCache }) {
  if (ghInfo.unknownFlag || segState.sawCdBefore || segState.sawEnvSplitBefore) return { match: true };
  if (ghInfo.group === 'auth') return { match: true };

  if (ghInfo.group === 'api') {
    const { endpoint } = ghInfo.api;
    if (!endpoint) return { match: true };

    if (ghInfo.hostnames.length > 0 && !/^[a-z][a-z0-9+.-]*:\/\//i.test(endpoint)) {
      const normalized = ghInfo.hostnames.map(normalizeHost);
      if (normalized.some(h => h === null || isGitHubHost(h))) return { match: true };
      const first = normalized[0];
      if (!normalized.every(h => h === first)) return { match: true };
      for (const r of ghInfo.globalRepos) {
        const res = evalRepoShorthand(r, ownerLogin);
        if (!res.ok || res.match) return { match: true };
      }
      return { match: false };
    }
    if (ghInfo.hostnames.length > 0) return { match: true };

    const epNoQf = endpoint.split(/[?#]/, 1)[0];
    if (/%|\.\.(?:\/|$)|(?:^|\/)\.(?:\/|$)|\/\//.test(epNoQf)) return { match: true };
    const m = /^\/?repos\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38})|\{owner\}|:owner)\/([^/]+)(?:\/|$)/.exec(epNoQf);
    if (!m) return { match: true };
    if (m[1] !== '{owner}' && m[1] !== ':owner') {
      const epOwner = m[1];
      if (!LOGIN_RE.test(epOwner)) return { match: true };
      if (epOwner.toLowerCase() === ownerLogin.toLowerCase()) return { match: true };
      for (const r of ghInfo.globalRepos) {
        const res = evalRepoShorthand(r, ownerLogin);
        if (!res.ok || res.match || res.owner.toLowerCase() !== epOwner.toLowerCase()) return { match: true };
      }
      return { match: false };
    }
  }

  if (ghInfo.accountScoped || ghInfo.group === 'gist') return { match: true };

  if (ghInfo.group === 'secret' || ghInfo.group === 'variable') {
    const beforeDashes = ghInfo.restArgs.includes('--') ? ghInfo.restArgs.slice(0, ghInfo.restArgs.indexOf('--')) : ghInfo.restArgs;
    for (const rawTok of beforeDashes) {
      const tok = rawTok.replaceAll('\\', '');
      if (
        tok === '-u' || tok === '--user' || tok.startsWith('--user=') ||
        tok === '-o' || tok.startsWith('-o') || tok === '--org' || tok.startsWith('--org=') ||
        /^-[A-Za-z]*[uo]/.test(tok)
      ) {
        return { match: true };
      }
    }
  }

  if (ghInfo.group === 'repo') {
    if (ghInfo.verb === 'fork') {
      const orgVals = [];
      let hitUnknown = false;
      let i = 0;
      while (i < ghInfo.afterVerb.length) {
        const t = ghInfo.afterVerb[i];
        if (t === '--') break;
        const g = consumeGhGlobalFlag(ghInfo.afterVerb, i, [], []);
        if (g.matched) {
          if (!g.ok) return { match: true };
          hitUnknown = true;
          i = g.next;
          continue;
        }
        if (t === '--org') {
          if (i + 1 >= ghInfo.afterVerb.length) return { match: true };
          orgVals.push(ghInfo.afterVerb[i + 1]);
          i += 2;
        } else if (t.startsWith('--org=')) {
          orgVals.push(t.slice('--org='.length));
          i++;
        } else if (t.startsWith('-') && t !== '-') {
          hitUnknown = true;
          i++;
        } else {
          i++;
        }
      }
      if (hitUnknown || orgVals.length === 0) return { match: true };
      for (const o of orgVals) {
        if (!o || o.toLowerCase() === '@me' || !LOGIN_RE.test(o) || o.toLowerCase() === ownerLogin.toLowerCase()) return { match: true };
      }
      const firstOrg = orgVals[0].toLowerCase();
      if (!orgVals.every(o => o.toLowerCase() === firstOrg)) return { match: true };
      return { match: false };
    }

    if (ghInfo.verb === 'create') {
      if (ghInfo.globalRepos.length > 0) return { match: true };
      let pos = null;
      for (let i = 0; i < ghInfo.afterVerb.length; i++) {
        const t = ghInfo.afterVerb[i];
        if (t === '--') break;
        if (t.startsWith('-')) break;
        pos = t;
        break;
      }
      if (!pos || !pos.includes('/')) return { match: true };
      const res = evalRepoShorthand(pos, ownerLogin);
      if (!res.ok || res.host !== 'github.com' || res.match) return { match: true };
      return { match: false };
    }

    if (!GH_REPO_POSITIONAL_EXEMPT_VERBS.has(ghInfo.verb)) {
      return { match: true };
    }
  }

  if (ghInfo.group === 'project') {
    const projectRepos = [...ghInfo.globalRepos];
    const ownerVals = [];
    let hitUnknown = false;
    let i = 0;
    while (i < ghInfo.afterVerb.length) {
      const t = ghInfo.afterVerb[i];
      if (t === '--') break;
      const g = consumeGhGlobalFlag(ghInfo.afterVerb, i, projectRepos, []);
      if (g.matched) {
        if (!g.ok) return { match: true };
        i = g.next;
        continue;
      }
      if (t === '--owner') {
        if (i + 1 >= ghInfo.afterVerb.length) return { match: true };
        ownerVals.push(ghInfo.afterVerb[i + 1]);
        i += 2;
      } else if (t.startsWith('--owner=')) {
        ownerVals.push(t.slice('--owner='.length));
        i++;
      } else if (t === '--url') {
        if (i + 1 >= ghInfo.afterVerb.length) return { match: true };
        i += 2;
      } else if (t.startsWith('--url=')) {
        i++;
      } else if (t.startsWith('-') && t !== '-') {
        hitUnknown = true;
        i++;
      } else {
        i++;
      }
    }
    if (hitUnknown || projectRepos.length > 0 || ownerVals.length === 0) return { match: true };
    for (const o of ownerVals) {
      if (!o || o.toLowerCase() === '@me' || !LOGIN_RE.test(o) || o.toLowerCase() === ownerLogin.toLowerCase()) return { match: true };
    }
    const firstOwner = ownerVals[0].toLowerCase();
    if (!ownerVals.every(o => o.toLowerCase() === firstOwner)) return { match: true };
    return { match: false };
  }

  let nonGithubHost = null;
  if (ghInfo.hostnames.length > 0) {
    const normalized = ghInfo.hostnames.map(normalizeHost);
    if (normalized.some(h => h === null)) return { match: true };
    const first = normalized[0];
    if (!normalized.every(h => h === first)) return { match: true };
    if (!isGitHubHost(first)) nonGithubHost = first;
  }

  const cliTargets = [...ghInfo.globalRepos];
  const allowPositionalUrl = GH_URL_EXEMPT_GROUPS.has(ghInfo.group) && !(ghInfo.group === 'issue' && ghInfo.verb === 'transfer');
  let sawTargetAfterUnknown = false;
  if (ghInfo.afterVerb) {
    let i = 0;
    let hitUnknown = false;
    let afterDashes = false;
    while (i < ghInfo.afterVerb.length) {
      const t = ghInfo.afterVerb[i];
      if (!afterDashes && t === '--') {
        afterDashes = true;
        i++;
        continue;
      }
      if (!afterDashes) {
        const g = consumeGhGlobalFlag(ghInfo.afterVerb, i, hitUnknown ? [] : cliTargets, []);
        if (g.matched) {
          if (!g.ok) return { match: true };
          if (hitUnknown) sawTargetAfterUnknown = true;
          i = g.next;
          continue;
        }
        if (t.startsWith('-') && t !== '-') {
          hitUnknown = true;
          i++;
          continue;
        }
      }
      const looksLikeUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^[^@/\s]+@[^:@/\s]+:/.test(t);
      const isRepoPosTarget = ghInfo.group === 'repo' && GH_REPO_POSITIONAL_EXEMPT_VERBS.has(ghInfo.verb) && t.includes('/');
      if (hitUnknown) {
        if (looksLikeUrl || isRepoPosTarget) sawTargetAfterUnknown = true;
      } else {
        if (looksLikeUrl && allowPositionalUrl) {
          cliTargets.push(t);
        } else if (isRepoPosTarget) {
          cliTargets.push(t);
        }
      }
      i++;
    }
  }

  if (sawTargetAfterUnknown) return { match: true };

  if (cliTargets.length > 0) {
    const parsed = cliTargets.map(t => evalRepoShorthand(t, ownerLogin));
    if (parsed.some(p => !p.ok || p.match)) return { match: true };
    const first = parsed[0];
    if (!parsed.every(p => p.host === first.host && p.owner.toLowerCase() === first.owner.toLowerCase())) return { match: true };
    if (nonGithubHost !== null && isGitHubHost(first.host)) return { match: true };
    return { match: false };
  }

  if (nonGithubHost !== null) return { match: false };

  if (segState.effectiveGhRepoTainted) return { match: true };
  if (segState.effectiveGhRepo) {
    const res = evalRepoShorthand(segState.effectiveGhRepo, ownerLogin);
    if (!res.ok || res.match) return { match: true };
    return { match: false };
  }

  if (ghInfo.group === 'repo') return { match: true };

  if (segState.gitDirTainted) return { match: true };
  const ck = segState.segEnvDirs.length === 0 ? 'gh:' : `gh:${JSON.stringify(segState.segEnvDirs)}`;
  if (scopeCache?.has(ck)) return scopeCache.get(ck);
  const scopeRes = resolveCwdRepoScope({
    cwd,
    dirs: segState.segEnvDirs,
    explicitRemoteName: null,
    isGitPush: false,
    isGh: true,
    ownerLogin,
    platform,
  });
  scopeCache?.set(ck, scopeRes);
  return scopeRes;
}

function checkGitOwnerScope(gitInfo, segState, { cwd, platform, scopeCache }) {
  if (segState.sawCdBefore || segState.sawEnvSplitBefore) return { match: true };
  if (gitInfo.hasUnknownLeadingOpt || gitInfo.hasAliasOpt) return { match: true };

  let explicitRemoteName = null;
  if (gitInfo.subcmd === 'push') {
    const pushTarget = parseGitPushTarget(gitInfo.subArgs);
    if (pushTarget.unknownFlag) return { match: true };
    if (pushTarget.target !== null) {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(pushTarget.target) || /^[^@/\s]+@[^:@/\s]+:/.test(pushTarget.target)) {
        const res = evalRepoUrl(pushTarget.target, null);
        return { match: !res.ok || res.match };
      }
      explicitRemoteName = pushTarget.target;
    }
  }

  if (gitInfo.hasGitDirOpt || gitInfo.hasConfigEnvOpt || gitInfo.hasExecPathOpt || segState.gitDirTainted || segState.gitCountOrParamsTainted || segState.envConfigInjectionActive) {
    return { match: true };
  }
  for (const co of gitInfo.cOpts) {
    const key = co.val.includes('=') ? co.val.slice(0, co.val.indexOf('=')) : co.val;
    if (GIT_SCOPE_OVERRIDE_KEY_RE.test(key)) return { match: true };
  }

  const hasDirs = segState.segEnvDirs.length > 0 || gitInfo.dirs.length > 0;
  const dirs = hasDirs ? [...segState.segEnvDirs, ...gitInfo.dirs] : segState.segEnvDirs;
  const isGitPush = gitInfo.subcmd === 'push';
  const ck = hasDirs
    ? `git1:${isGitPush ? 1 : 0}:${explicitRemoteName ?? ''}:${JSON.stringify(dirs)}`
    : `git0:${isGitPush ? 1 : 0}:${explicitRemoteName ?? ''}`;
  if (scopeCache?.has(ck)) return scopeCache.get(ck);
  const scopeRes = resolveCwdRepoScope({
    cwd,
    dirs,
    explicitRemoteName,
    isGitPush,
    isGh: false,
    ownerLogin: null,
    platform,
  });
  scopeCache?.set(ck, scopeRes);
  return scopeRes;
}

// ------------------------------------------------------------ entry point: answerCall

function buildGhReason(provider, posterOn, isFreeText, group) {
  if (group === 'stack') {
    return `Plain gh writes are blocked while agent-identity is on for ${provider}. Link open pull requests by number, bottom first, with node "$HOME/.pact/tools/gh-app.mjs" gh --provider ${provider} -R <owner>/<repo> -- stack link <bottom> <next>. Don't use gh stack merge: it can't pin a reviewed head. Merge as "Stacked pull requests" in ~/.pact/review.md says.`;
  }
  if (posterOn && isFreeText) {
    return `Plain gh writes are blocked while agent-identity is on for ${provider}. Use node "$HOME/.pact/tools/poster.mjs" for free-text GitHub posts, or node "$HOME/.pact/tools/gh-app.mjs" gh --provider ${provider} -R <owner>/<repo> -- <args> for other writes (for assignees, pass --add-assignee <owner> explicitly; @me resolves to the app).`;
  }
  return `Plain gh writes are blocked while agent-identity is on for ${provider}. Use node "$HOME/.pact/tools/gh-app.mjs" gh --provider ${provider} -R <owner>/<repo> -- <args> (for assignees, pass --add-assignee <owner> explicitly; @me resolves to the app).`;
}

function buildGitconfigReason(provider) {
  return `The pinned gitconfig for ${provider} is missing or unreadable; run node "$HOME/.pact/tools/gh-app.mjs" setup --provider ${provider} (or refresh).`;
}

// With the gitconfig already in the environment, a write on its own passes and
// the refusal names no prefix: a Claude Code worktree session refuses a command
// that sets GIT_CONFIG_GLOBAL.
// Otherwise the prefix names the gitconfig as a quoted literal, which the
// GIT_CONFIG_GLOBAL check accepts whatever HOME or USERPROFILE hold: a hook's
// environment can lack HOME (Claude Code's on Windows does) while the shell
// that runs the command sets it. A path the check would refuse as a literal
// keeps the variable form. An unknown shell (Antigravity's send_input) gets
// the Bash form, the only one the check accepts there.
function buildGitDenyReason(provider, platform, shell, gitconfig, envHoldsGitconfig) {
  if (envHoldsGitconfig) {
    return `Plain git writes are blocked while agent-identity is on for ${provider}. The session's environment already points git at the pinned app: run each git write as its own call, with no pipe, subshell, { } block, background &, backticks or $(...), and with no GIT_CONFIG_GLOBAL prefix.`;
  }
  const literal = typeof gitconfig === 'string' && !/[$`\p{Cc}]/u.test(gitconfig) && !gitconfig.startsWith('~');
  if (platform === 'win32' && shell !== 'bash' && shell !== 'unknown') {
    if (literal && !WIN_PATH_BAD.test(gitconfig)) {
      return `Plain git writes are blocked while agent-identity is on for ${provider}. Start the call with $env:GIT_CONFIG_GLOBAL = '${gitconfig.replaceAll("'", "''")}'; $env:GIT_TERMINAL_PROMPT = '0'; then the git write, in a call with no block, pipe, subshell, && or ||, so git writes use the pinned app.`;
    }
    return `Plain git writes are blocked while agent-identity is on for ${provider}. Start the call with $env:GIT_CONFIG_GLOBAL = "$env:USERPROFILE/.pact/gh-app-${provider}.gitconfig"; $env:GIT_TERMINAL_PROMPT = '0'; then the git write, in a call with no block, pipe, subshell, && or ||, so git writes use the pinned app.`;
  }
  if (literal) {
    // Bash takes no escaped ' inside single quotes, and neither does the check.
    const quoted = gitconfig.includes("'") ? `"${gitconfig.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"` : `'${gitconfig}'`;
    return `Plain git writes are blocked while agent-identity is on for ${provider}. Put GIT_CONFIG_GLOBAL=${quoted} GIT_TERMINAL_PROMPT=0 right before each git command (inside any subshell or pipe too) so git writes use the pinned app.`;
  }
  return `Plain git writes are blocked while agent-identity is on for ${provider}. Put GIT_CONFIG_GLOBAL="$HOME/.pact/gh-app-${provider}.gitconfig" GIT_TERMINAL_PROMPT=0 right before each git command (inside any subshell or pipe too) so git writes use the pinned app.`;
}

function hasUnsafeShellEscape(segState, subcmdIdx, bash) {
  const { rawTokens, at } = segState;
  const checkEnd = subcmdIdx >= at ? subcmdIdx : rawTokens.length - 1;
  for (let i = at; i < rawTokens.length; i++) {
    const rt = rawTokens[i];
    const inSingle = rt.startsWith("'") && rt.endsWith("'");
    if (inSingle) continue;
    const isQuoted = rt.startsWith('"') && rt.endsWith('"');
    const isFlag = rt.startsWith('-') || rt.startsWith('\\') || rt.startsWith('`');
    if (bash) {
      if ((i <= checkEnd || !isQuoted || isFlag) && rt.includes('\\')) {
        if (!(!isFlag && i > checkEnd && /^[A-Za-z]:\\/.test(rt))) return true;
      }
    } else {
      if ((i <= checkEnd || !isQuoted || isFlag) && rt.includes('`')) return true;
    }
  }
  return false;
}

function isOverwriteEligible(command, bashMode, psMode, bashSegState, psSegState, bashGitInfo, psGitInfo, expectedGitconfig, env, platform) {
  const isWin = platform === 'win32';
  if (/[\r\n\0\p{Cc}]/u.test(expectedGitconfig)) return false;
  if (isWin && WIN_PATH_BAD.test(expectedGitconfig)) return false;

  if (bashMode.hasRawNewline || psMode.hasRawNewline) return false;
  if (bashMode.sawComment || psMode.sawComment) return false;
  if (bashMode.hasNonSemiSep || psMode.hasNonSemiSep) return false;
  if (bashMode.hasAnySeparator || psMode.hasAnySeparator) return false;
  if (bashMode.segments.length !== 1 || psMode.segments.length !== 1) return false;
  if (bashSegState.at !== 0 || psSegState.at !== 0) return false;
  if (programName(bashSegState.tokens[0]) !== 'git' || programName(psSegState.tokens[0]) !== 'git') return false;
  if (command.includes('$(') || bashMode.hasBashSubst) return false;

  if (bashGitInfo.hasUnknownLeadingOpt || psGitInfo.hasUnknownLeadingOpt) return false;
  if (bashGitInfo.hasAliasOpt || psGitInfo.hasAliasOpt) return false;
  if (hasUnsafeShellEscape(bashSegState, bashGitInfo.subcmdTokenIdx, true)) return false;
  if (hasUnsafeShellEscape(psSegState, psGitInfo.subcmdTokenIdx, false)) return false;

  if (isWin && (/^\s*set\s+/i.test(command) || /^\s*[A-Za-z_][A-Za-z0-9_]*=/.test(command))) return false;
  if (bashSegState.gitConfigOverrideInSeg || psSegState.gitConfigOverrideInSeg) return false;
  if (bashGitInfo.hasConfigEnvOpt || psGitInfo.hasConfigEnvOpt) return false;

  for (const name of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_SYSTEM', 'GIT_ASKPASS', 'SSH_ASKPASS']) {
    const val = getEnvVar(env, name, isWin);
    if (val !== undefined && val !== '') return false;
  }

  for (const [info, segState] of [[bashGitInfo, bashSegState], [psGitInfo, psSegState]]) {
    for (const co of info.cOpts) {
      const key = co.val.includes('=') ? co.val.slice(0, co.val.indexOf('=')) : co.val;
      if (GIT_CONFIG_OVERRIDE_KEY_RE.test(key)) return false;
      const rawTok = segState.rawTokens[co.rawIdx] ?? '';
      if (rawTok.includes('`')) return false;
    }
  }
  return true;
}

/** @typedef {{ decision: string, id: string, reason?: string, overwriteCommand?: string }} GuardAnswer */
/**
 * The identity parser's answer (PACT-187 S2.2): a deny, or Antigravity's rewrite, never an allow. Each hook acts only
 * on deny, ask and overwrite_ask and fails `internal` on any other decision; this type is the early warning.
 * @typedef {{ decision: 'deny' | 'overwrite_ask', id: string, reason: string, overwriteCommand?: string }} IdentityAnswer
 */

/**
 * The identity rewrite with the table's ask added to its reason (PACT-187 S2.1): the owner is still asked, and what
 * they approve is the rewritten command. The added text is fixed but for the rule's id.
 * @param {IdentityAnswer} identity @param {{ decision: string, id: string }} tableAsk @returns {IdentityAnswer}
 */
function withTableAsk(identity, tableAsk) {
  return { ...identity, reason: `${identity.reason} The pact's guard also asks the owner before this command (rule ${tableAsk.id}).` };
}

/** The fixed reason of R-POST (PACT-187 T4b S5.2), the poster's routing check: it never names the command. */
const POST_ROUTE_REASON = "The pact's guard sends plain gh writes to the poster here: post through the poster (poster.mjs), or gh-app.mjs gh for a write the poster doesn't take.";

/**
 * Evaluate one hook call against rules and (lazily) identity pins. With `parser: false` (PACT-187 S4) the identity
 * parser isn't called: the answer is the table's alone, its rows, the hook's gh and git environment checks, its asks
 * and R-POST. With `parser: 'cell'` (PACT-187 T4b S2.1) the call answers that way exactly when the platform is win32,
 * the table's identity block holds ghEnv true and CLAUDE_CODE_REMOTE is unset or empty; otherwise the parser runs.
 * Claude Code's hook passes 'cell'; the others keep the default, true.
 * @returns {GuardAnswer | null}
 */
export function answerCall({ command, provider, cwd, canOverwrite = false, parser = /** @type {boolean | 'cell'} */ (true), env = process.env, tableFile = TABLE, pinFile, platform = process.platform, shell } = {}) {
  if (typeof command !== 'string' || !PROVIDERS.includes(provider) || typeof canOverwrite !== 'boolean' || (typeof parser !== 'boolean' && parser !== 'cell')) fail('call');
  if (shell !== undefined && !SHELLS.includes(shell)) fail('call');
  if (command.length > COMMAND_MAX) fail('size');

  let tableText;
  try {
    tableText = readFileSync(tableFile, 'utf8');
  } catch {
    fail('table');
  }
  const doc = parseTableDoc(tableText);
  const isWinPlatform = platform === 'win32';
  // PACT-187 T4b S2.1, S2.2: the cell answers from the rows alone; anything but ghEnv true leaves the parser on.
  const rowsOnly = parser === false || (parser === 'cell' && isWinPlatform && doc.identity?.ghEnv === true && !getEnvVar(env, 'CLAUDE_CODE_REMOTE', isWinPlatform));
  // PACT-186: a row for another harness is dropped before any matching. PACT-187 T4b S4.1: answering from the rows
  // alone, the PATH row's command-text check is retired; the hook's own PATH stays ghEnvLost's.
  const rows = doc.rules.filter(r => (!r.harness || r.harness === provider) && !(rowsOnly && r.unless === 'keeps-path'));

  const bashMode = tokenizeMode(command, true);
  const psMode = tokenizeMode(command, false);

  // 1. Table rules first (every provider) + single-pass identity candidate scan
  const checkTable = rows.length > 0;
  const denyRulesByWord = new Map();
  const askRulesByWord = new Map();
  const denyContains = [];
  const askContains = [];
  // The identity rows' own kinds (PACT-186), every one a deny.
  const envRows = [];
  const gitConfigRows = [];
  // PACT-187 T4b S3: the identity checks, in the table's order.
  const checkRows = [];
  if (checkTable) {
    for (let ri = 0; ri < rows.length; ri++) {
      const r = rows[ri];
      if (r.env) envRows.push({ ri, r });
      else if (r.gitConfig) gitConfigRows.push({ ri, r });
      else if (r.identityCheck) checkRows.push({ ri, r });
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
  }

  let bestDenyIdx = Infinity;
  let bestAskIdx = Infinity;
  let hasCandidate = Boolean(bashMode.hasDeepBacktick);
  const identityEnabled = Boolean(doc.identity?.enabled);
  const resolvedPinPath = identityEnabled ? resolvePinPath(tableFile, pinFile) : null;
  const expectedGitconfigGuess = resolvedPinPath
    ? `${dirname(resolvedPinPath)}/gh-app-${provider}.gitconfig`.replaceAll('\\', '/')
    : null;
  const envGitConfigGlobal = getEnvVar(env, 'GIT_CONFIG_GLOBAL', isWinPlatform);
  const envHoldsGitconfig = Boolean(envGitConfigGlobal && expectedGitconfigGuess &&
    normComparePath(envGitConfigGlobal, isWinPlatform) === normComparePath(expectedGitconfigGuess, isWinPlatform));
  const envHasConfigInjection = (() => {
    for (const k of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_SYSTEM']) {
      const v = getEnvVar(env, k, isWinPlatform);
      if (v !== undefined && v !== '') return true;
    }
    return Boolean(envGitConfigGlobal) && !envHoldsGitconfig;
  })();
  let sawConfigInjectionToken = envHasConfigInjection || psMode.hasDotNetEnv || psMode.hasEnvBraced;
  let sawNonBuiltinGit = false;
  // PACT-186: what the env rows' `unless` compares with, and the overrides SetEnvironmentVariable makes in the whole call.
  /** @type {{ provider: string, expectedGitconfig: string | null, isWin: boolean, rawGitconfigOk?: boolean }} */
  const envCtx = { provider, expectedGitconfig: expectedGitconfigGuess, isWin: isWinPlatform };
  // PACT-187 T4b S4.2: a whole call that only lists the Env: drive gets no env row's answer.
  const envListing = shell === 'powershell' && !/[\r\n]/.test(command) && ENV_LISTING_RE.test(command);
  let setHits = [];
  if (envRows.length > 0 || checkRows.length > 0) {
    // Each segment's overrides, read once for the whole call, so that a GIT_CONFIG_GLOBAL spelling is judged against
    // every HOME override and every other spelling in the call (PACT-187 S3.4, S3.5). S4.4: the pact's own token
    // diagnostics, exactly, hold none.
    for (const modeInfo of [bashMode, psMode]) {
      for (const seg of modeInfo.segments) {
        const segAt = programAt(seg.tokens);
        seg.envHits = envListing || tokenDiagnostic(seg, shell) ? [] : envHits(seg.tokens.join(' '), segAt < seg.tokens.length ? programName(seg.tokens[segAt]) : '');
      }
    }
    setHits = setEnvVarHits(command);
  }
  if (envRows.length > 0) {
    envCtx.rawGitconfigOk = rawGitconfigOk(setHits);
    if (setHits.length > 0) for (const { ri, r } of envRows) if (ri < bestDenyIdx && envRowMet(r, setHits, envCtx)) bestDenyIdx = ri;
  }
  // PACT-186: with the gh environment installed, a candidate gh call is checked against the hook's own environment (Claude Code's alone).
  const ghEnvCheck = identityEnabled && doc.identity.ghEnv === true && provider === 'claude';
  let ghCandidate = false;
  let gitCandidate = false;
  let envOptionSeen = false;

  /**
   * Whether every raw spelling of GIT_CONFIG_GLOBAL in the call passes (PACT-187 S3.4): each segment's, which must be
   * no fewer than the assignments its quote-stripped text holds, so none is hidden from this reading; each PowerShell
   * assignment's whole right-hand side in the call's text, a pipeline included; and each SetEnvironmentVariable
   * literal, which nothing may follow but , or ).
   * @param {{ name: string, glob: RegExp | null, kind: string }[]} setHits
   */
  function rawGitconfigOk(setHits) {
    const all = [bashMode, psMode].flatMap(m => m.segments.flatMap(s => s.envHits)).concat(setHits);
    const pinHome = resolvedPinPath ? dirname(dirname(resolvedPinPath)) : null;
    const sameAsPinHome = name => {
      const v = getEnvVar(env, name, isWinPlatform);
      return Boolean(v && pinHome) && normComparePath(v, isWinPlatform) === normComparePath(pinHome, isWinPlatform);
    };
    const ctx = {
      shell, provider, expectedGitconfig: expectedGitconfigGuess, isWin: isWinPlatform,
      // S3.5: any override of HOME or USERPROFILE in the call, a clear of the whole environment included.
      homeTainted: all.some(h => h.kind === 'clear' || ['HOME', 'USERPROFILE'].some(n => (h.glob ? h.glob.test(n) : h.name === n))),
      hookHomeOk: sameAsPinHome('HOME'),
      hookProfileOk: sameAsPinHome('USERPROFILE'),
    };
    for (const modeInfo of [bashMode, psMode]) {
      for (const seg of modeInfo.segments) {
        const assigned = seg.envHits.filter(h => h.name === 'GIT_CONFIG_GLOBAL' && h.kind === 'set' && h.op === '=').length;
        const spellings = rawGitconfigSpellings(seg.rawTokens.join(' '));
        if (spellings.length < assigned) return false;
        if (!spellings.every(s => rawGitconfigPasses(s.value, s.startsWord, ctx))) return false;
      }
    }
    // A PowerShell assignment's right-hand side runs past the | that ends its segment, so it is read from the call's text too.
    for (const m of command.matchAll(PS_ASSIGN_RE)) {
      if ((m[1] ?? m[2]).toUpperCase() !== 'GIT_CONFIG_GLOBAL' || m[3] !== '=') continue;
      const value = rawPsRhsAt(command, m.index + m[0].length);
      if (!/^\$null$/i.test(value) && !rawGitconfigPasses(value, false, ctx)) return false;
    }
    for (const m of command.matchAll(SET_ENV_VAR_RE)) {
      if (m[2].toUpperCase() !== 'GIT_CONFIG_GLOBAL' || !m[3]) continue;
      if (!/^\s*[,)]/.test(command.slice(m.index + m[0].length))) return false;
      if (!rawGitconfigPasses(`${m[3]}${m[4]}${m[3]}`, false, ctx)) return false;
    }
    return true;
  }

  for (const modeInfo of [bashMode, psMode]) {
    for (const seg of modeInfo.segments) {
      const tokens = seg.tokens;
      const at = programAt(tokens);
      const prog = at < tokens.length ? programName(tokens[at]) : '';
      seg.at = at;
      seg.prog = prog;

      if (checkTable) {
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
          const textOf = r => (r.anyCase ? (lowered ??= anyCaseText(segText)) : segText);
          let lowered;
          for (const { ri, r } of denyContains) {
            if (ri < bestDenyIdx && containsMatch(textOf(r), r.contains, r.wordEnd === true, r.flagCluster === true)) bestDenyIdx = ri;
          }
          if (bestDenyIdx === Infinity) {
            for (const { ri, r } of askContains) {
              if (ri < bestAskIdx && containsMatch(textOf(r), r.contains, r.wordEnd === true, r.flagCluster === true)) bestAskIdx = ri;
            }
          }
        }
        if (envRows.length > 0) {
          const hits = seg.envHits;
          if (hits.length > 0) for (const { ri, r } of envRows) if (ri < bestDenyIdx && envRowMet(r, hits, envCtx)) bestDenyIdx = ri;
        }
        for (const { ri, r } of gitConfigRows) if (ri < bestDenyIdx && gitConfigRowMet(r, tokens, at)) bestDenyIdx = ri;
      }
      if (ghEnvCheck && !ghCandidate) ghCandidate = GH_WORD_RE.test(anyCaseText(tokens.join(' ')));
      if (ghEnvCheck && !gitCandidate) gitCandidate = GIT_WORD_RE.test(gitWordText(tokens.join(' ')));
      // PACT-187 T4b S4.3: the pact's own env -u NODE_OPTIONS form, the only env in the call, isn't one.
      if (ghEnvCheck && !envOptionSeen) envOptionSeen = envWithOption(tokens) && !pactNodeEnv(seg, command);

      if (identityEnabled && !hasCandidate) {
        if (!sawConfigInjectionToken) {
          if (PS_ENV_ITEM_CMDS.has(prog) && tokens.slice(at + 1).some(t => /(?:^|[^A-Za-z0-9_])env:/i.test(t))) {
            sawConfigInjectionToken = true;
          } else {
            for (let ti = 0; ti < tokens.length; ti++) {
              const tok = tokens[ti];
              if (tok.length >= 16 && /git_(?:config_(?:count|parameters|system|global)|terminal_prompt)/i.test(tok)) {
                sawConfigInjectionToken = true;
                break;
              }
            }
          }
        }
        if (at < tokens.length) {
          if (prog === 'gh') hasCandidate = true;
          else if (prog === 'git') {
            const gitInfo = parseGitSegment(tokens, at);
            if (gitInfo.isGuarded) hasCandidate = true;
            else if (gitInfo.subcmd && !GIT_BUILTIN_READ_SUBCOMMANDS.has(gitInfo.subcmd)) {
              sawNonBuiltinGit = true;
            }
          } else if ((prog === 'env' || prog === 'time' || prog === 'timeout' || prog === 'mise') && inspectWrapperUnknown(tokens, at)) hasCandidate = true;
        }
        if (sawConfigInjectionToken && sawNonBuiltinGit) hasCandidate = true;
      }
    }
  }

  // PACT-187 T4b S3: each identity check before the best deny so far, in the table's order; the first that refuses
  // answers with its own id and fixed reason.
  if (checkRows.length > 0) {
    const cx = {
      command, modes: [bashMode, psMode], setHits, env, isWin: isWinPlatform, provider, pinnedGitconfig: expectedGitconfigGuess,
      rawCtx: { shell, provider, expectedGitconfig: expectedGitconfigGuess, isWin: isWinPlatform, homeTainted: true, hookHomeOk: false, hookProfileOk: false },
    };
    for (const { ri, r } of checkRows) {
      if (ri >= bestDenyIdx) break;
      const met = identityCheckAnswer(r.identityCheck, cx);
      if (met) return { decision: 'deny', id: met.id, reason: met.reason };
    }
  }
  if (bestDenyIdx < Infinity) return { decision: 'deny', id: rows[bestDenyIdx].id };
  const tableAsk = bestAskIdx < Infinity ? { decision: 'ask', id: rows[bestAskIdx].id } : null;

  if (ghCandidate) {
    const ghConfig = `${dirname(resolvedPinPath)}/gh-config`;
    const lost = ghEnvLost(env, ghConfig, isWinPlatform);
    if (lost.length > 0) return { decision: 'deny', id: 'identity-gh-env', reason: ghEnvReason(lost) };
    // The structural denies: no env option, no hand on the gh config folder, and a folder holding the placeholder alone.
    if (envOptionSeen) return { decision: 'deny', id: 'identity-gh-env', reason: GH_ENV_OPTION_REASON };
    if (GH_CONFIG_NAMED_RE.test(command.toLowerCase())) return { decision: 'deny', id: 'identity-gh-env', reason: GH_CONFIG_NAMED_REASON };
    if (!ghConfigHoldsHostsOnly(ghConfig)) return { decision: 'deny', id: 'identity-gh-env', reason: GH_CONFIG_EXTRA_REASON };
    if (!ghHostsIntact(ghConfig)) return { decision: 'deny', id: 'identity-gh-env', reason: GH_HOSTS_REASON };
  }
  // PACT-187 S3.6: a call holding git as a word is checked against the hook's own git environment, as gh is.
  if (gitCandidate) {
    const lost = gitEnvLost(env, expectedGitconfigGuess, isWinPlatform);
    if (lost.length > 0) return { decision: 'deny', id: 'identity-git-env', reason: gitEnvReason(lost) };
  }

  // A table deny answers first. An identity answer then wins over a table ask: a deny, so an ask row in the same
  // command never turns it into a prompt, and Antigravity's rewrite, which carries the ask in its reason, so the
  // command the owner approves is the rewritten one (PACT-187 S2).
  if (rowsOnly) return postRoute() ?? tableAsk;
  const identity = identityAnswer();
  if (identity) return identity.decision === 'overwrite_ask' && tableAsk ? withTableAsk(identity, tableAsk) : identity;
  return tableAsk;

  /**
   * R-POST (PACT-187 T4b S5.2), the poster's routing check, answering from the rows alone with posterOn: a segment the
   * guard's gh write reader counts as a write, in either mode at programAt, or a wrapper with an unknown flag before a
   * gh word. A policy check, not an identity one: a write it misses still goes out as the app.
   * @returns {IdentityAnswer | null}
   */
  function postRoute() {
    if (doc.identity?.posterOn !== true) return null;
    for (const modeInfo of [bashMode, psMode]) {
      for (const seg of modeInfo.segments) {
        const at = programAt(seg.tokens);
        if (at >= seg.tokens.length) continue;
        const write = programName(seg.tokens[at]) === 'gh'
          ? parseGhSegment(seg.tokens, at).isWrite
          : inspectWrapperUnknown(seg.tokens, at)?.kind === 'gh';
        if (write) return { decision: 'deny', id: 'identity-gh-post', reason: POST_ROUTE_REASON };
      }
    }
    return null;
  }

  /** @returns {IdentityAnswer | null} */
  function identityAnswer() {
    // 2. Lazy identity pin gate
    if (!identityEnabled || !hasCandidate) return null;

    const pin = readPinFile(resolvedPinPath);
    if (!pin || !Object.hasOwn(pin.apps, provider)) return null;

    const ownerLogin = pin.owner.login;
    const pactDir = dirname(resolvedPinPath);
    const homeDir = dirname(pactDir);
    const expectedGitconfig = expectedGitconfigGuess;
    const scopeCache = new Map();

    const hasOverrideWord = GIT_OVERRIDE_WORD_RE.test(command) || GIT_C_KEY_RE.test(command);
    const analyzeOpts = { env, platform, expectedGitconfig, homeDir, hasOverrideWord };
    const bashStates = analyzeMode(bashMode, true, analyzeOpts);
    const psStates = analyzeMode(psMode, false, analyzeOpts);

    const isUnknownShell = shell === 'unknown';
    const allowBashExempt = shell !== 'powershell' && !isUnknownShell;
    const allowPsExempt = shell !== 'bash' && !isUnknownShell;

    const segsAgree = (a, b) =>
      a.rawTokens.length === b.rawTokens.length &&
      a.tokenOffsets.every((off, idx) => off === b.tokenOffsets[idx] && a.rawTokens[idx] === b.rawTokens[idx]);

    const canCrossExempt = (exemptStates, otherStates, otherMode, hits, satisfiedInfo, allowFlag) => {
      if (hits.length === 0) return false;
      if (!allowFlag && !isUnknownShell) return false;
      if (
        otherMode.sawComment ||
        otherMode.sawHeredoc ||
        otherMode.sawHereString ||
        otherMode.sawStopParse ||
        otherMode.hasSubexprInDoubleQuotes ||
        otherMode.hasExpandableHereStringWithDollar ||
        otherMode.hasBashSubst ||
        otherMode.hasDeepBacktick ||
        otherMode.hasPsSubexpr
      ) {
        return false;
      }
      const otherByOffset = new Map();
      for (const os of otherStates) {
        const off = os.tokenOffsets[0] ?? -1;
        if (!otherByOffset.has(off)) otherByOffset.set(off, os);
      }
      const inlineTargetOffsets = new Set();
      let maxTargetOffset = -1;
      let needsPrefixCheck = false;
      for (const h of hits) {
        if (h.forceDeny || !h.st) return false;
        const st = h.st;
        if (
          st.gitConfigOverrideInSeg ||
          st.gitCountOrParamsTainted ||
          st.envConfigInjectionActive ||
          st.gitDirTainted ||
          st.effectiveGhRepoTainted ||
          st.sawCdBefore ||
          st.sawEnvSplitBefore
        ) {
          return false;
        }
        const info = satisfiedInfo.get(h.key ?? segKey(st));
        if (!info) return false;
        if (isUnknownShell && !info.isInline) return false;
        const assignSeg = exemptStates[info.assignSegIdx];
        if (!assignSeg) return false;
        const otherAssign = otherByOffset.get(assignSeg.tokenOffsets[0] ?? -1);
        if (!otherAssign || !segsAgree(assignSeg, otherAssign)) return false;
        if (info.isInline) inlineTargetOffsets.add(otherAssign.tokenOffsets[0] ?? -1);
        if (info.targetOffset > maxTargetOffset) maxTargetOffset = info.targetOffset;
        if (!info.isInline) needsPrefixCheck = true;
      }
      for (let oi = 0; oi < otherStates.length && (otherStates[oi].tokenOffsets[0] ?? 0) <= maxTargetOffset; oi++) {
        const os = otherStates[oi];
        if (os.segSawDisqualifier && !inlineTargetOffsets.has(os.tokenOffsets[0] ?? -1)) return false;
      }
      if (needsPrefixCheck) {
        let ei = 0;
        let oi = 0;
        while (ei < exemptStates.length && (exemptStates[ei].tokenOffsets[0] ?? 0) < maxTargetOffset) {
          const es = exemptStates[ei++];
          const os = otherStates[oi++];
          if (!os || !segsAgree(es, os)) return false;
        }
        if (oi < otherStates.length && (otherStates[oi].tokenOffsets[0] ?? 0) < maxTargetOffset) return false;
      }
      return true;
    };

    // 3. Plain gh write check (all providers; beats any git identity match)
    const segKey = st => `${st.tokenOffsets[st.at] ?? -1}:${JSON.stringify(st.tokens.slice(st.at))}`;
    const evalGhMode = (states, isBash, otherHasModeGhRepo) => {
      /** @type {{ key: string | null, forceDeny: boolean, st: any, answer: IdentityAnswer }[]} */
      const hits = [];
      const satisfiedInfo = new Map();
      let usedModeGhRepo = false;
      if (isBash && bashMode.hasDeepBacktick && /\bgh\b/i.test(command)) {
        hits.push({ key: null, forceDeny: true, st: null, answer: { decision: 'deny', id: 'identity-gh', reason: buildGhReason(provider, doc.identity.posterOn, false) } });
        return { hits, satisfiedInfo, usedModeGhRepo };
      }
      for (const st of states) {
        if (!isBash && st.startsWithAssign) continue;
        if (st.segSplitOrUnknown?.kind === 'gh') {
          hits.push({ key: null, forceDeny: true, st, answer: { decision: 'deny', id: 'identity-gh', reason: buildGhReason(provider, doc.identity.posterOn, false) } });
          continue;
        }
        if (st.segSplitOrUnknown && st.segSplitOrUnknown.kind !== 'git' && provider === 'claude') {
          if (st.segSplitOrUnknown.type === 'env-unknown' || st.segSplitOrUnknown.badSplit) {
            hits.push({ key: null, forceDeny: true, st, answer: { decision: 'deny', id: 'identity-gh', reason: buildGhReason(provider, doc.identity.posterOn, false) } });
          }
          continue;
        }
        if (st.prog === 'gh') {
          const ghInfo = parseGhSegment(st.tokens, st.at);
          if (ghInfo.isWrite) {
            const scope = checkGhOwnerScope(ghInfo, st, { ownerLogin, cwd, platform, scopeCache });
            if (scope.match) {
              hits.push({ key: null, forceDeny: false, st, answer: { decision: 'deny', id: 'identity-gh', reason: buildGhReason(provider, doc.identity.posterOn, ghInfo.isFreeText, ghInfo.group) } });
              if (!otherHasModeGhRepo) break;
            } else if (st.usedModeGhRepo) {
              usedModeGhRepo = true;
              satisfiedInfo.set(segKey(st), {
                assignSegIdx: st.ghRepoAssignSegIdx,
                isInline: st.usedModeInlineGhRepo,
                targetOffset: st.tokenOffsets[st.at] ?? 0,
              });
            }
          }
        }
      }
      return { hits, satisfiedInfo, usedModeGhRepo };
    };

    const bashGh = evalGhMode(bashStates, true, psStates.hasAnyModeGhRepo);
    if (bashGh.hits.length > 0 && !psStates.hasAnyModeGhRepo) return bashGh.hits[0].answer;
    const psGh = evalGhMode(psStates, false, bashStates.hasAnyModeGhRepo);
    const bashGhExemptsPs = bashGh.hits.length === 0 && bashGh.usedModeGhRepo &&
      canCrossExempt(bashStates, psStates, psMode, psGh.hits, bashGh.satisfiedInfo, allowBashExempt);
    const psGhExemptsBash = psGh.hits.length === 0 && psGh.usedModeGhRepo &&
      canCrossExempt(psStates, bashStates, bashMode, bashGh.hits, psGh.satisfiedInfo, allowPsExempt);
    if (bashGh.hits.length > 0 && !psGhExemptsBash) return bashGh.hits[0].answer;
    if (psGh.hits.length > 0 && !bashGhExemptsPs) return psGh.hits[0].answer;

    // 4. Plain git write check (all providers; claude passes normal settings-env writes and catches overrides/unsets)

    let gitconfigOkCache = null;
    const verifyGitconfig = () => {
      if (gitconfigOkCache !== null) return gitconfigOkCache;
      let gst;
      try {
        gst = lstatSync(expectedGitconfig);
        gitconfigOkCache = !gst.isSymbolicLink() && gst.isFile();
      } catch {
        gitconfigOkCache = false;
      }
      return gitconfigOkCache;
    };

    const evalGitMode = (states, isBash, otherHasModeGitAssign) => {
      const hits = [];
      const satisfiedInfo = new Map();
      let guardedCount = 0;
      let usedModeAssign = false;
      let missingGitconfig = false;
      if (isBash && bashMode.hasDeepBacktick) {
        guardedCount++;
        if (!verifyGitconfig()) return { hits, satisfiedInfo, guardedCount, usedModeAssign, missingGitconfig: true };
        hits.push({ key: null, forceDeny: true, gitInfo: null, st: null });
        return { hits, satisfiedInfo, guardedCount, usedModeAssign, missingGitconfig };
      }
      for (const st of states) {
        if (!isBash && st.startsWithAssign) continue;
        if (st.segSplitOrUnknown && (st.segSplitOrUnknown.kind === 'git' || st.segSplitOrUnknown.kind === 'ambiguous')) {
          guardedCount++;
          if (!verifyGitconfig()) {
            missingGitconfig = true;
            break;
          }
          hits.push({ key: null, forceDeny: true, gitInfo: null, st });
          continue;
        }
        if (st.prog === 'git') {
          const gitInfo = parseGitSegment(st.tokens, st.at);
          const r9Guarded = st.envConfigInjectionActive && Boolean(gitInfo.subcmd) && !GIT_BUILTIN_READ_SUBCOMMANDS.has(gitInfo.subcmd);
          if (!gitInfo.isGuarded && !r9Guarded) continue;
          const scope = checkGitOwnerScope(gitInfo, st, { cwd, platform, scopeCache });
          if (!scope.match) continue;
          guardedCount++;
          if (!verifyGitconfig()) {
            missingGitconfig = true;
            break;
          }
          const hasCOverride = r9Guarded || gitInfo.hasConfigEnvOpt || gitInfo.hasAliasOpt || gitInfo.cOpts.some(co => {
            const key = co.val.includes('=') ? co.val.slice(0, co.val.indexOf('=')) : co.val;
            return GIT_CONFIG_OVERRIDE_KEY_RE.test(key);
          });
          if (st.gitConfigSatisfied && !hasCOverride) {
            if (st.usedModeAssign) {
              usedModeAssign = true;
              satisfiedInfo.set(segKey(st), {
                assignSegIdx: st.gitConfigAssignSegIdx,
                isInline: st.usedModeInlineGitConfig,
                targetOffset: st.tokenOffsets[st.at] ?? 0,
              });
            }
            continue;
          }
          hits.push({ key: null, forceDeny: hasCOverride, gitInfo, st });
          if (!otherHasModeGitAssign && (states.length > 1 || !canOverwrite || hasCOverride)) break;
        }
      }
      return { hits, satisfiedInfo, guardedCount, usedModeAssign, missingGitconfig };
    };

    const bashGit = evalGitMode(bashStates, true, psStates.hasAnyModeGitAssign);
    if (bashGit.missingGitconfig) return { decision: 'deny', id: 'identity-gitconfig', reason: buildGitconfigReason(provider) };
    if (bashGit.hits.length > 0 && !psStates.hasAnyModeGitAssign && (bashStates.length > 1 || !canOverwrite || bashGit.hits[0].forceDeny)) {
      return { decision: 'deny', id: 'identity-git', reason: buildGitDenyReason(provider, platform, shell, expectedGitconfig, envHoldsGitconfig) };
    }
    const psGit = evalGitMode(psStates, false, bashStates.hasAnyModeGitAssign);
    if (psGit.missingGitconfig) return { decision: 'deny', id: 'identity-gitconfig', reason: buildGitconfigReason(provider) };

    const bashGitExemptsPs = bashGit.hits.length === 0 && bashGit.usedModeAssign &&
      canCrossExempt(bashStates, psStates, psMode, psGit.hits, bashGit.satisfiedInfo, allowBashExempt);
    const psGitExemptsBash = psGit.hits.length === 0 && psGit.usedModeAssign &&
      canCrossExempt(psStates, bashStates, bashMode, bashGit.hits, psGit.satisfiedInfo, allowPsExempt);

    const activeHit = bashGit.hits.length > 0 && !psGitExemptsBash
      ? bashGit.hits[0]
      : psGit.hits.length > 0 && !bashGitExemptsPs
        ? psGit.hits[0]
        : null;

    if (!activeHit) return null;

    const multiGuarded = bashGit.guardedCount > 1 || psGit.guardedCount > 1;
    if (
      canOverwrite &&
      !activeHit.forceDeny &&
      !multiGuarded &&
      activeHit.gitInfo &&
      bashStates.length === 1 &&
      psStates.length === 1
    ) {
      const bashGitInfo = parseGitSegment(bashStates[0].tokens, bashStates[0].at);
      const psGitInfo = parseGitSegment(psStates[0].tokens, psStates[0].at);
      if (isOverwriteEligible(command, bashMode, psMode, bashStates[0], psStates[0], bashGitInfo, psGitInfo, expectedGitconfig, env, platform)) {
        const overwriteCommand = platform === 'win32'
          ? `$env:GIT_CONFIG_GLOBAL = '${expectedGitconfig.replaceAll("'", "''")}'; $env:GIT_TERMINAL_PROMPT = '0'; ${command}`
          : `GIT_CONFIG_GLOBAL='${expectedGitconfig.replaceAll("'", "'\\''")}' GIT_TERMINAL_PROMPT=0 ${command}`;
        return {
          decision: 'overwrite_ask',
          id: 'identity-git',
          reason: `Setting GIT_CONFIG_GLOBAL for ${provider} so git writes use the pinned app.`,
          overwriteCommand,
        };
      }
    }

    return {
      decision: 'deny',
      id: 'identity-git',
      reason: buildGitDenyReason(provider, platform, shell, expectedGitconfig, envHoldsGitconfig),
    };
  }
}
