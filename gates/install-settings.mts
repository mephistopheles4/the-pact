// The merge into settings.json: the overlay's keys and lists, the deny and ask
// rules, and the entries the record keeps.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { CLEANER_ASK, DENY_KEYS, LINE_CHARS, LIVE_OWN_SETTINGS, RETIRED_ASK, RETIRED_DENY, SWITCH_DENY, TERMINAL_ASK, formatPlain, formatRule } from './install-core.mts';
import { claudeGuardPlan, isClaudeGuardHook } from './install-guard.mts';
import { type ListPlan, NO_COMPACT, NO_USAGE, eventShown, hooksPlan, innerHooks, isPactHook, ownStatusLine, pathKey, statusLinePlan } from './install-hooks.mts';
import { IDENTITY_ENV_HIDDEN } from './install-identity-core.mts';
import { Num, canonical, isMap, listOf, ruleString, toJsonValue, toMaps, valueAt } from './install-json.mts';
import { BANNED_SETTINGS } from './shared.mts';

// ------------------------------------------------------------ the merge

function mergeDeep(a, b) {
  const r = new Map<string, any>(a);
  for (const [k, v] of b) {
    if (isMap(v)) r.set(k, mergeDeep(isMap(r.get(k)) ? r.get(k) : new Map(), v));
    else r.set(k, v);
  }
  return r;
}

/** The ordinal, sorted union of two rule lists. */
function union(x, y?) {
  const set = new Set<string>();
  for (const i of [...listOf(x), ...listOf(y)]) if (i !== null && i !== undefined) set.add(ruleString(i));
  return [...set].sort();
}

/** The live ask list's entries that are retired pact rules, as rule strings, sorted, once each. */
function retiredIn(live) {
  const lp = live.get('permissions');
  if (!isMap(lp) || !lp.has('ask')) return [];
  return union(lp.get('ask')).filter(r => RETIRED_ASK.includes(r));
}

/**
 * The live settings with the overlay merged in (S6, L5): the overlay wins,
 * objects merge, the plugin keys stay the owner's, and the allow, deny and ask
 * lists are unioned and sorted ordinally, so the owner's own rules survive.
 * Then the retired pact rules leave the ask list (#265), matched exactly.
 * `hooks` never go through that deep merge: they merge by key (hooksPlan), and
 * `autoCompactWindow` follows `compact.window` (#482).
 */
export function mergeSettings(live, overlay, deny = NO_DENY, compact = NO_COMPACT, ask = NO_DENY, identity = NO_IDENTITY, overlayDrop = [], claudeGuard = null, usage = NO_USAGE) {
  // #482: hooks never go through the deep merge, which would replace an owner's list; they merge by key below.
  // Nor does statusLine, which the usage plan sets, wraps or puts back.
  const plain = new Map<string, any>(overlay);
  plain.delete('hooks');
  plain.delete('statusLine');
  const m = mergeDeep(live, plain);
  // With no overlay, the merge shares the live permissions map; every change below is made on a copy.
  if (isMap(m.get('permissions'))) m.set('permissions', new Map<string, any>(m.get('permissions')));
  if (compact.scripts !== null) {
    const hp = hooksPlan(live, overlay.get('hooks') ?? null, compact);
    if (hp.hooks === undefined) m.delete('hooks');
    else m.set('hooks', hp.hooks);
    const had = live.get('autoCompactWindow');
    if (compact.window > 0) m.set('autoCompactWindow', new Num(String(compact.window)));
    else if (compact.recorded !== null && had instanceof Num && had.raw === String(compact.recorded)) m.delete('autoCompactWindow');
  }
  // The usage hook's statusLine; its hook is in the one entry above.
  if (usage.script !== null) {
    const sp = statusLinePlan(live, overlay, usage);
    if (sp.value === undefined) m.delete('statusLine');
    else m.set('statusLine', sp.value);
  }
  if (claudeGuard !== null) {
    const cg = claudeGuardPlan(m, claudeGuard.entry ?? null, claudeGuard);
    if (cg.hooks === undefined) m.delete('hooks');
    else m.set('hooks', cg.hooks);
  }
  for (const k of LIVE_OWN_SETTINGS) if (live.has(k)) m.set(k, live.get(k));
  const pa = isMap(live.get('permissions')) ? live.get('permissions') : new Map();
  const pb = overlay.has('permissions') ? overlay.get('permissions') : new Map();
  for (const k of ['allow', 'deny', 'ask']) if (pa.has(k) || pb.has(k)) m.get('permissions').set(k, union(pa.get(k), pb.get(k)));
  const mp = m.get('permissions');
  if (isMap(mp) && mp.has('ask')) mp.set('ask', mp.get('ask').filter(r => !RETIRED_ASK.includes(r)));
  if (deny.add.length || deny.drop.length) {
    if (!isMap(m.get('permissions'))) m.set('permissions', new Map());
    const p = m.get('permissions');
    p.set('deny', union(p.get('deny'), deny.add).filter(r => !deny.drop.includes(r)));
  }
  // #523: the cleaner's ask rules, after the retired filter, so only the plan's own rules are added or dropped.
  if (ask.add.length || ask.drop.length) {
    if (!isMap(m.get('permissions'))) m.set('permissions', new Map());
    const p = m.get('permissions');
    p.set('ask', union(p.get('ask'), ask.add).filter(r => !ask.drop.includes(r)));
    // PACT-240: a removal that empties the ask list takes the list with it, as it found the file before the install.
    if (ask.drop.length && p.get('ask').length === 0) p.delete('ask');
  }
  // #603: the identity switch's two env keys, set or dropped as the plan says; an env left empty goes with them.
  if (identity.set.size || identity.drop.length) {
    const env = new Map<string, any>(isMap(m.get('env')) ? m.get('env') : []);
    for (const [k, v] of identity.set) env.set(k, v);
    for (const k of identity.drop) env.delete(k);
    if (env.size) m.set('env', env);
    else m.delete('env');
  }
  for (const key of overlayDrop) {
    const [top, name] = key.split('.');
    if (name === undefined) m.delete(top);
    else if (isMap(m.get(top))) m.get(top).delete(name);
  }
  return m;
}

// A plan's record is a list, or for the deny rules a list per record key (switchDenyPlan); the merge never reads it.
const NO_DENY = Object.freeze({ add: [], drop: [], record: [] as any });
const NO_IDENTITY = Object.freeze({ set: new Map(), drop: [], record: {} });

// ------------------------------------------------------------ the overlay's plain keys

/** The overlay's keys that are neither a list nor a hook: auto mode and its skipped prompt. */
export const OVERLAY_KEYS = Object.freeze(['permissions.defaultMode', 'skipAutoPermissionPrompt']);
const same = (a, b) => a !== undefined && b !== undefined && canonical(a) === canonical(b);

/**
 * Which of the overlay's plain keys the install owns. With an overlay applied,
 * `record` holds each key the record already listed, and each whose value the
 * live settings don't hold yet: a value already there is the owner's. With none
 * (Claude Code taken out), `drop` holds each recorded key whose live value is
 * still the recorded one. `recorded` is the record's entries.
 */
export function overlayKeysPlan(live, overlay, recorded) {
  const record = [];
  const drop = [];
  for (const key of OVERLAY_KEYS) {
    const was = recorded.find(e => e.key === key);
    const want = valueAt(overlay, key);
    if (want !== undefined) {
      if (was || !same(valueAt(live, key), want)) record.push(key);
    } else if (was && same(valueAt(live, key), toMaps(was.value))) drop.push(key);
  }
  return { record, drop };
}

// ------------------------------------------------------------ the switches' rules

/**
 * Every switch's deny rules for this install (#438 S2.3), each
 * switch planned as the cleaner's always were: on, its fixed rules not yet in
 * the live deny list are added, and its record keeps those the record already
 * held that are still its rules, plus the added; off, only rules both recorded
 * and its own are dropped, and its record holds none. A rule is the pact's when
 * the record lists it under any key; no two switches share one. The retired
 * rules' plan joins the drops. `on` names the switches on; `recorded` and the plan's record map each key of DENY_KEYS to its rules.
 */
export function switchDenyPlan(live, on, recorded) {
  const all = Object.values(DENY_KEYS).flatMap(k => recorded[k] ?? []);
  const plans = Object.entries(DENY_KEYS).map(([s, key]) => ({ key, plan: denyPlan(live, SWITCH_DENY[s], on.includes(s), all) }));
  const drop = [...plans.flatMap(p => p.plan.drop), ...retiredDenyPlan(live, all).drop];
  return {
    add: plans.flatMap(p => p.plan.add),
    drop: [...new Set(drop)],
    record: Object.fromEntries(plans.map(p => [p.key, p.plan.record])),
  };
}

/**
 * The cleaner's ask rules for this install (#523 S3b): the same plan as the
 * deny rules, over the ask list and CLEANER_ASK, and recorded under cleanerAsk.
 * On, the rules not yet in the live ask list are added; off, only rules both
 * recorded and fixed are dropped, so an identical rule the owner wrote stays.
 */
export function cleanerAskPlan(live, toolsOn, recorded) {
  return denyPlan(live, CLEANER_ASK, toolsOn.includes('cleaner'), recorded, 'ask');
}

/** The terminal ask rule's plan (PACT-240): the cleaner's plan over TERMINAL_ASK, on while Claude Code is in. */
export function terminalAskPlan(live: Map<string, any>, on: boolean, recorded: string[]) {
  return denyPlan(live, TERMINAL_ASK, on, recorded, 'ask');
}
/** Two plans over one list as the one plan the merge and the record take. */
export const joinPlans = (a: ListPlan, b: ListPlan): ListPlan =>({ add: [...a.add, ...b.add], drop: [...a.drop, ...b.drop], record: [...a.record, ...b.record] });

/** The retired rules' plan: it only drops, each rule both recorded and live, and records none. */
export function retiredDenyPlan(live, recorded) {
  return denyPlan(live, RETIRED_DENY, false, recorded);
}

function denyPlan(live, fixed, on, recorded, list = 'deny') {
  const lp = live.get('permissions');
  const had = isMap(lp) ? listOf(lp.get(list)).map(ruleString) : [];
  const ours = recorded.filter(r => fixed.includes(r));
  if (!on) return { add: [], drop: ours.filter(r => had.includes(r)), record: [] };
  const add = fixed.filter(r => !had.includes(r));
  return { add, drop: [], record: [...new Set([...ours, ...add])] };
}

// ------------------------------------------------------------ the settings entries the record keeps

/**
 * Every settings entry this install wrote into `path`, for the record: each
 * permission rule it added, each of the overlay's plain keys it set, each env
 * key it set, the window, and each of the overlay's hooks, each with its value
 * and the value's hash. An entry the
 * merged settings don't hold (a hook event that isn't a list) is left out.
 * `deny` holds the cleaner's rules, written as before; `keyedDeny` maps each
 * other switch's record key to its rules, each entry carrying that key.
 */
export function settingsEntries({ harness, path, merged, deny, keyedDeny = {}, ask, identityEnv, window, hooks, hash, overlayKeys = [], claudeGuard = null, usage = null }) {
  const out = [];
  // The value as the record reads it back: plain JSON, a number a number.
  const add = (key, value, recordKey = null) => out.push({ harness, path, key, ...(recordKey === null ? {} : { recordKey }), value: JSON.parse(JSON.stringify(toJsonValue(value))), sha256: hash(Buffer.from(canonical(value), 'utf8')) });
  for (const rule of deny) add('permissions.deny', rule);
  for (const [recordKey, rules] of Object.entries<any>(keyedDeny)) for (const rule of rules) add('permissions.deny', rule, recordKey);
  for (const rule of ask) add('permissions.ask', rule);
  for (const key of overlayKeys) {
    const value = valueAt(merged, key);
    if (value !== undefined) add(key, value);
  }
  for (const [k, v] of Object.entries(identityEnv)) add(`env.${k}`, v);
  if (window > 0) {
    add('autoCompactWindow', new Num(String(window)));
  }
  for (const [event, groups] of hooks ?? []) for (const g of groups) for (const h of innerHooks(g)) add(`hooks.${event}`, event === 'PreToolUse' ? g : h);
  if (claudeGuard !== null) add('hooks.PreToolUse', claudeGuard);
  // The statusLine the pact left, while the usage hook is on.
  if (usage !== null) {
    if (merged.has('statusLine') && ownStatusLine(merged.get('statusLine'), usage.key, usage.platform)) add('statusLine', merged.get('statusLine'));
  }
  return out.filter(e => !entryDrift([e], merged).length);
}

/** Each recorded entry the live settings no longer hold as recorded, as a drift line naming the file and the key only. */
export function entryDrift(entries, live) {
  const out = [];
  const permissions = isMap(live.get('permissions')) ? live.get('permissions') : new Map();
  const env = isMap(live.get('env')) ? live.get('env') : new Map();
  const hooks = isMap(live.get('hooks')) ? live.get('hooks') : new Map();
  for (const e of entries) {
    const val = toMaps(e.value);
    const want = canonical(val);
    const [top, name = ''] = e.key.split('.');
    let held;
    if (top === 'permissions') held = listOf(permissions.get(name)).some(r => canonical(r) === want);
    else if (top === 'env') held = env.has(name) && canonical(env.get(name)) === want;
    else if (e.key === 'hooks.PreToolUse') held = isMap(val) && listOf(hooks.get(name)).some(g => isMap(g) && canonical(g.get('matcher') ?? null) === canonical(val.get('matcher')) && innerHooks(val).every(h => innerHooks(g).some(x => canonical(x) === canonical(h))));
    else if (top === 'hooks') held = listOf(hooks.get(name)).some(g => innerHooks(g).some(h => canonical(h) === want));
    else held = live.has(e.key) && canonical(live.get(e.key)) === want;
    if (!held) out.push(`${e.path} ${formatPlain(e.key)} (the pact's entry changed since the install)`);
  }
  return out;
}

// ------------------------------------------------------------ the changes and the live settings

const pathIn = (map, segs) => {
  let v = map;
  for (const s of segs) {
    if (!isMap(v) || !v.has(s)) return { has: false };
    v = v.get(s);
  }
  return { has: true, value: v };
};

/** What the merge changes, told from the overlay's side only (S6, L6): a live value is never printed. */
export function settingsChanges(live, overlay, deny = NO_DENY, ask = NO_DENY, identity = NO_IDENTITY) {
  const paths = [];
  for (const [top, v] of overlay) {
    // The hooks block merges by key and prints its own lines (hookLines, #482); statusLine prints in the usage block.
    if (top === 'hooks' || top === 'statusLine') continue;
    if ((top === 'env' || top === 'permissions') && isMap(v)) for (const k of v.keys()) paths.push([top, k]);
    else paths.push([top]);
  }
  const out = [];
  for (const segs of paths) {
    const name = segs.join('.');
    const now = pathIn(overlay, segs).value;
    const old = pathIn(live, segs);
    if (name === 'permissions.allow' || name === 'permissions.deny' || name === 'permissions.ask') {
      const had = old.has && Array.isArray(old.value) ? old.value.map(ruleString) : [];
      for (const rule of listOf(now)) if (!had.includes(ruleString(rule))) out.push(`  + ${name}: ${formatRule(ruleString(rule))}`);
    } else if (!old.has || canonical(old.value) !== canonical(now)) out.push(`  set ${name} = ${formatPlain(canonical(now))}`);
  }
  // A removal prints the pact's own retired rule, never a live entry (#265).
  for (const rule of retiredIn(live)) out.push(`  - permissions.ask: ${formatRule(rule)}`);
  // The cleaner's rules are the pact's fixed list, so printing them shows no live entry (#438).
  const shown = new Set(out);
  for (const rule of deny.add) if (!shown.has(`  + permissions.deny: ${formatRule(rule)}`)) out.push(`  + permissions.deny: ${formatRule(rule)}`);
  for (const rule of deny.drop) out.push(`  - permissions.deny: ${formatRule(rule)}`);
  // #523: the cleaner's ask rules, the pact's fixed list as well.
  for (const rule of ask.add) if (!shown.has(`  + permissions.ask: ${formatRule(rule)}`)) out.push(`  + permissions.ask: ${formatRule(rule)}`);
  for (const rule of ask.drop) out.push(`  - permissions.ask: ${formatRule(rule)}`);
  // #603: the identity switch's env keys. The gitconfig's path is the owner's own, so it is named, not printed.
  // PACT-186: GH_CONFIG_DIR's and PATH's values are never printed.
  const hidden = IDENTITY_ENV_HIDDEN as Record<string, string>;
  for (const [k, v] of identity.set) out.push(Object.hasOwn(hidden, k) ? `  set env.${k} (${hidden[k]})` : `  set env.${k} = ${v === '' ? '""' : formatPlain(v)}`);
  for (const k of identity.drop) out.push(`  - env.${k}`);
  return out;
}

function bannedKeys(v) {
  const found = new Set<string>();
  const stack = [v];
  while (stack.length) {
    const x = stack.pop();
    if (isMap(x)) {
      for (const [k, c] of x) {
        if (BANNED_SETTINGS.includes(k)) found.add(k);
        stack.push(c);
      }
    } else if (Array.isArray(x)) stack.push(...x);
  }
  return [...found].sort();
}

/**
 * Warnings about the live file (S6, L7): a banned key, retired pact ask rules
 * still there (#265), a mode other than auto, and (#482) a hook the pact did
 * not install, once per event. The owner's own keys are named
 * once, capped; env names are only counted, since a name can say what a secret
 * is for.
 */
export function liveSettingsLines(live, overlay, compact = NO_COMPACT, claudeGuard = null, usage = NO_USAGE) {
  const out = [];
  const usageKey = usage.script === null ? null : pathKey(usage.script, usage.platform);
  // A statusLine the usage plan wraps, or one the pact wrote, is told in the usage block.
  const statusTold = usageKey !== null && (usage.on || ownStatusLine(live.get('statusLine'), usageKey, usage.platform) !== null);
  for (const k of bannedKeys(live)) if (!LIVE_OWN_SETTINGS.includes(k) && !(k === 'statusLine' && statusTold)) out.push(`WARN: settings.json holds ${k}, a command-running setting the pact never sets.`);
  // #482: a hook the pact did not install, once per event; the pact's own, matched by key, draw nothing.
  const lh = live.get('hooks');
  if (isMap(lh) && (compact.scripts !== null || claudeGuard !== null)) {
    const ours = (event, h) => (compact.scripts !== null && isPactHook(h, compact.scripts, compact.platform)) || (event === 'PreToolUse' && claudeGuard !== null && isClaudeGuardHook(h, claudeGuard.key, claudeGuard.platform, claudeGuard.command));
    for (const [event, groups] of lh) {
      if (Array.isArray(groups) && groups.some(g => innerHooks(g).some(h => !ours(event, h)))) out.push(`WARN: settings.json holds a hook the pact did not install: ${eventShown(event)}`);
    }
  }
  const lp = live.get('permissions');
  const retired = retiredIn(live).length;
  if (retired) out.push(`NOTE: settings.json holds ${retired} of the pact's retired ask rules; --apply removes them.`);
  const mode = isMap(lp) ? lp.get('defaultMode') : undefined;
  if (mode !== 'auto') out.push('WARN: settings.json: permissions.defaultMode is not auto; --apply sets it.');
  const ownWindow = (v) => compact.window > 0 || (compact.recorded !== null && v instanceof Num && v.raw === String(compact.recorded));
  const own = [...live.keys()].filter(k => !overlay.has(k) && !(k === 'autoCompactWindow' && ownWindow(live.get(k))) && (!BANNED_SETTINGS.includes(k) || LIVE_OWN_SETTINGS.includes(k))).sort();
  if (own.length) {
    const names = own.slice(0, 20).map(k => {
      const n = formatPlain(k);
      return n.length > 40 ? `${n.slice(0, 40)}...` : n;
    });
    let line = `NOTE: live keys the pact does not set (yours, not checked): ${names.join(', ')}`;
    if (own.length > 20) line += ` and ${own.length - 20} more`;
    if (line.length > LINE_CHARS) line = `${line.slice(0, LINE_CHARS)}...`;
    out.push(line);
  }
  const le = live.get('env');
  const oe = overlay.get('env');
  if (isMap(le)) {
    const n = [...le.keys()].filter(k => !(isMap(oe) && oe.has(k))).length;
    if (n) out.push(`NOTE: live env names the pact does not set: ${n}`);
  }
  return out;
}

/** The guard, in the settings Claude Code reads (S6, X7; #265): auto mode, and no retired pact ask rule left. An absent ask list holds; one that is not a list fails. */
export function guardHolds(after) {
  const ap = isMap(after) ? after.get('permissions') : null;
  if (!isMap(ap) || ap.get('defaultMode') !== 'auto') return false;
  if (!ap.has('ask')) return true;
  const ask = ap.get('ask');
  return Array.isArray(ask) && !ask.some(x => RETIRED_ASK.includes(x));
}
