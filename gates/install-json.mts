// Reading and writing settings JSON exactly: a number keeps its source text and
// an object its keys' order.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { JSON_DEPTH_MAX } from './shared.mts';

/** A JSON number held as its source text, so it is never rounded. */
export class Num {
  declare raw: string;
  constructor(raw) {
    this.raw = raw;
  }
}
export const isMap = (v): v is Map<string, any> => v instanceof Map;

function depthOf(v) {
  let max = 0;
  const stack = [[v, 1]];
  while (stack.length) {
    const [x, d] = stack.pop();
    if (x === null || typeof x !== 'object' || x instanceof Num) continue;
    max = Math.max(max, d);
    for (const c of Array.isArray(x) ? x : Object.values(x)) stack.push([c, d + 1]);
  }
  return max;
}

export function toMaps(v) {
  if (Array.isArray(v)) return v.map(toMaps);
  if (v === null || typeof v !== 'object' || v instanceof Num) return v;
  const m = new Map();
  for (const k of Object.keys(v)) m.set(k, toMaps(v[k]));
  return m;
}

/**
 * Settings text as maps, or null when it is not one strict JSON object (S6,
 * L4): no comments or trailing commas, case-sensitive keys, the last of two
 * equal keys wins, at most 64 levels deep, a leading byte order mark dropped,
 * as PowerShell's reader did. Numbers keep their source text. A __proto__ key
 * is a plain key.
 */
export function readSettings(text) {
  let v;
  try {
    v = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, /** @param ctx Node 24 hands the number's source text (ES2025, past the checked lib). */ (k: string, val: any, ctx?: { source: string }) => (typeof val === 'number' ? new Num(ctx.source) : val));
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v) || v instanceof Num) return null;
  if (depthOf(v) > JSON_DEPTH_MAX) return null;
  return toMaps(v);
}

export function toJsonValue(v) {
  // JSON.rawJSON is Node 24's (ES2025), past the checked lib.
  if (v instanceof Num) return (JSON as any).rawJSON(v.raw);
  if (Array.isArray(v)) return v.map(toJsonValue);
  if (isMap(v)) {
    const o = Object.create(null);
    for (const [k, x] of v) Object.defineProperty(o, k, { value: toJsonValue(x), enumerable: true, writable: true, configurable: true });
    return o;
  }
  return v;
}

/** Settings maps as the text the install writes: two-space JSON, numbers as their source text. */
export const settingsText = m => `${JSON.stringify(toJsonValue(m), null, 2)}\n`;

/** Key-order-insensitive text, to tell a real change from a reformat. */
export function canonical(v) {
  if (isMap(v)) return `{${[...v.keys()].sort().map(k => `${JSON.stringify(k)}:${canonical(v.get(k))}`).join(',')}}`;
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v instanceof Num) return v.raw;
  return JSON.stringify(v);
}

/** A rule list item as PowerShell's [string] read it. */
export const ruleString = v => (v instanceof Num ? v.raw : typeof v === 'boolean' ? (v ? 'True' : 'False') : isMap(v) || Array.isArray(v) ? canonical(v) : String(v));
export const listOf = v => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
export const valueAt = (map, key) => {
  const [top, name] = key.split('.');
  if (name === undefined) return map.get(top);
  return isMap(map.get(top)) ? map.get(top).get(name) : undefined;
};
