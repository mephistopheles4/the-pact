// The count of work the gate's tests share (PACT-300): checks "it is fast" beside the time ratio in wait.mts. The same code on
// the same input reads the same characters on every machine, and runs the same blocks to within a few percent, as V8
// counts them, so a test compares the count at one size with the count at twice it.
import { Session } from 'node:inspector';

type Cost = [object, string, (on: any, args: any[], result?: any) => number];
/** The native calls that read or build text or a list, each with the characters or items one call goes through at most. */
const COSTS: Cost[] = [
  [String.prototype, 'indexOf', (s, [part, from = 0], r) => (r === -1 ? s.length : r + part.length) - Math.min(from, s.length)],
  [String.prototype, 'includes', (s, [, from = 0]) => s.length - Math.min(from, s.length)],
  [String.prototype, 'lastIndexOf', (s, [, from = s.length], r) => Math.min(from, s.length) - Math.max(r, 0)],
  ...['slice', 'substring', 'toLowerCase', 'toUpperCase', 'trim', 'trimStart', 'trimEnd', 'repeat'].map((name): Cost => [String.prototype, name, (_s, _args, r) => r.length]),
  ...['split', 'replaceAll'].map((name): Cost => [String.prototype, name, s => s.length]),
  [Array.prototype, 'indexOf', (list, [, from = 0], r) => (r === -1 ? list.length : r + 1) - Math.min(from, list.length)],
  [Array.prototype, 'includes', (list, [, from = 0]) => list.length - Math.min(from, list.length)],
  ...['slice', 'concat', 'splice', 'join'].map((name): Cost => [Array.prototype, name, (_list, _args, r) => r.length]),
];

/**
 * Loads a fresh copy of the module at `url` with its work counted. `work(run)` calls `run` and returns `chars`, what the
 * native calls in COSTS and the regular expressions under it went through, and `blocks`, how often the module's own blocks
 * of code ran, loops included, as V8's block coverage counts them. The module takes no counter and is not changed. Not in
 * the count: the blocks of a module it imports; native work COSTS doesn't name, such as a list spread or two long strings
 * compared; and a regular expression that backtracks. Only ratioToLinear in wait.mts can show those. End with `stop`.
 */
export async function countWork(url) {
  const session = new Session();
  session.connect();
  const post = (method, params?) => {
    let answer: any;
    session.post(method, params, (e, result) => {
      if (e) throw e;
      answer = result;
    });
    return answer;
  };
  post('Profiler.enable');
  // Before the load: V8 counts blocks only in code it compiles after this.
  post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const fresh = `${url}#counted`;
  const module = await import(fresh);

  const work = run => {
    let chars = 0;
    const undo = [];
    const replace = (on, name, make) => {
      const native = on[name];
      on[name] = make(native);
      undo.push(() => { on[name] = native; });
    };
    post('Profiler.takePreciseCoverage'); // what ran before counts for nothing
    try {
      for (const [on, name, cost] of COSTS) {
        replace(on, name, native => function (...args) {
          const r = Reflect.apply(native, this, args);
          chars += cost(this, args, r);
          return r;
        });
      }
      // test, match, matchAll, replace and split with a regular expression all go through exec once it is replaced.
      replace(RegExp.prototype, 'exec', native => function (text) {
        const from = this.global || this.sticky ? this.lastIndex : 0;
        const r: any = Reflect.apply(native, this, [text]);
        if (r) chars += r.index + r[0].length - from;
        else chars += this.sticky ? 1 : Math.max(0, String(text).length - from);
        return r;
      });
      run();
    } finally {
      for (const back of undo) back();
    }
    const script = post('Profiler.takePreciseCoverage').result.find(s => s.url === fresh);
    const blocks = (script?.functions ?? []).flatMap(f => f.ranges).reduce((sum, range) => sum + range.count, 0);
    return { chars, blocks };
  };
  return { module, work, stop: () => session.disconnect() };
}
