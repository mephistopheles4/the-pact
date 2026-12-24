// The gate tests' hygiene rules (PACT-319): ESLint's own no-restricted-* rules over gates/tests. A test waits for the
// event, not for a time, and checks what the code does, not how its source is worded ("Writing a gate test" in
// docs/agents/gate-tests.md). gates/eslint/check.mjs runs this after the suite in CI's gate job and never fixes a file.
// Strings and comments are not code to ESLint, so a program a test writes for a child process is not read.
// gates/tests/wait.mjs alone may name a timer and write the wait; gates/tests/source-pins.test.mjs alone may read
// shipped code as text, each test in it a pin with its reason above it, for the owner to approve.
// Each name holds under either ending, .mjs or .mts (PACT-210).
import { stripTypeScriptTypes } from 'node:module';
// ESLint's own parser. It comes with ESLint, at the version gates/package-lock.json pins.
import * as espree from 'espree';

const NEXT = {
  timer: "wait for what you check with until from gates/tests/wait.mjs; for the product's own times, a mocked clock (t.mock.timers), set before the code takes its timers.",
  stopwatch: 'count the work (entries read, calls, parses) instead of timing it, or wait for the event with until.',
  limit: "assert order, a cause, or a count of work, not a duration; a hang is ended by until's one deadline.",
  timeout: 'drop the timeout, or give one of at least 60 s that only ends a hang; to test a product limit, hand the product its own shorter setting and wait for its refusal.',
  copy: 'import until from gates/tests/wait.mjs instead of writing a copy.',
  source: 'run the code and check what it does; a copy that must agree with its source, or a property no run can show, goes in gates/tests/source-pins.test.mjs as a pin with its reason, for the owner to approve.',
};
const say = (/** @type {keyof typeof NEXT} */ rule, /** @type {string} */ what) => `test-hygiene/${rule}: ${what}. NEXT: ${NEXT[rule]}`;

const TIMER_NAMES = ['setTimeout', 'setInterval', 'setImmediate'];
const TIMERS_MODULE = /^(node:)?timers(\/promises)?$/;
const timerGlobals = TIMER_NAMES.map(name => ({ name, message: say('timer', name) }));
const timerImports = ['timers', 'node:timers', 'timers/promises', 'node:timers/promises'].map(name => ({ name, message: say('timer', 'the timers module') }));
const timerProps = [
  ...TIMER_NAMES.map(property => ({ object: 'globalThis', property, message: say('timer', property) })),
  { object: 'Atomics', property: 'wait', message: say('timer', 'Atomics.wait') },
  { object: 'Atomics', property: 'waitAsync', message: say('timer', 'Atomics.waitAsync') },
  { object: 'scheduler', property: 'wait', message: say('timer', 'scheduler.wait') },
  { object: 'AbortSignal', property: 'timeout', message: say('timer', 'AbortSignal.timeout') },
];
const stopwatchProps = [
  { object: 'performance', property: 'now', message: say('stopwatch', 'performance.now') },
  { object: 'process', property: 'hrtime', message: say('stopwatch', 'process.hrtime') },
  { object: 'console', property: 'time', message: say('stopwatch', 'console.time') },
  { object: 'console', property: 'timeEnd', message: say('stopwatch', 'console.timeEnd') },
  { object: 'console', property: 'timeLog', message: say('stopwatch', 'console.timeLog') },
];

const DATE_NOW = "CallExpression[callee.object.name='Date'][callee.property.name='now']";
const SPAWNS = 'spawnSync|execFileSync|execSync|spawn|execFile|exec|fork';
const timerSyntax = [
  { selector: `CallExpression[callee.name='require'][arguments.0.value=${TIMERS_MODULE}]`, message: say('timer', 'the timers module') },
  { selector: `ImportExpression[source.value=${TIMERS_MODULE}]`, message: say('timer', 'the timers module') },
];
const stopwatchSyntax = [
  { selector: "MemberExpression[object.name='Date'][property.name='now']:not(CallExpression > MemberExpression.callee)", message: say('stopwatch', 'Date.now handed on uncalled') },
];
const limitSyntax = [
  { selector: `BinaryExpression[operator=/^[<>]=?$/]:has(> ${DATE_NOW})`, message: say('limit', 'a clock read compared') },
  { selector: `BinaryExpression[operator='-'][left.callee.object.name='Date'][left.callee.property.name='now'][right.type=/^(Identifier|MemberExpression|CallExpression)$/]`, message: say('limit', 'a clock read taken from another') },
];
const timeoutSyntax = [
  { selector: `CallExpression:matches([callee.name=/^(${SPAWNS}|test|it|describe)$/], [callee.property.name=/^(${SPAWNS})$/]) > ObjectExpression > Property[key.name='timeout'][value.value<60000]`, message: say('timeout', 'a timeout under 60 s') },
];
const copySyntax = [
  { selector: ':matches(FunctionDeclaration, VariableDeclarator)[id.name=/^(until|untilEnded|comes)$/]', message: say('copy', 'a copy of the shared wait') },
];
// A read of the repository's own JavaScript, rooted at REPO, GATE or this file's URL, never a test's copy of it,
// matched where it is read: a string method called on it, or the text handed to a regular expression or an assert.
// A read copied into a fixture is not a finding. A read kept in a name and matched later is a blind spot of selectors.
const SHIPPED_READ = "CallExpression[callee.name='readFileSync']:has(Literal[value=/\\.m?[jt]s$/]):has(:matches(Identifier[name=/^(REPO|GATE)$/], MetaProperty)):not(:has(Literal[value='tests']))";
const sourceSyntax = [
  { selector: `CallExpression[callee.property.name=/^(match|matchAll|includes|indexOf|search|startsWith|endsWith|split)$/] > MemberExpression.callee > ${SHIPPED_READ}.object`, message: say('source', 'shipped code read as text and matched') },
  { selector: `CallExpression[callee.property.name=/^(test|exec|match|doesNotMatch)$/] > ${SHIPPED_READ}`, message: say('source', 'shipped code read as text and matched') },
];

// A rule given its severity alone keeps the options an earlier config object gave it, so a rule with nothing to
// restrict here is turned off.
// The shared wait (timers off) may name a timer, read the clock and write the wait; it keeps the timeout and source rules.
const rules = ({ timers = true, source = true } = {}) => ({
  'no-restricted-globals': timers ? ['error', ...timerGlobals] : 'off',
  'no-restricted-imports': timers ? ['error', { paths: timerImports }] : 'off',
  'no-restricted-properties': timers ? ['error', ...timerProps, ...stopwatchProps] : 'off',
  'no-restricted-syntax': ['error', ...(timers ? [...timerSyntax, ...copySyntax, ...stopwatchSyntax, ...limitSyntax] : []), ...timeoutSyntax, ...(source ? sourceSyntax : [])],
});

// ESLint's parser reads no types. Node blanks them out in place, so each finding keeps its line and column.
const typed = {
  meta: { name: 'espree-without-types' },
  parse: (/** @type {string} */ code, /** @type {object} */ options) => espree.parse(stripTypeScriptTypes(code), { ...options, loc: true, range: true, tokens: true, comment: true }),
};

export default [
  { files: ['gates/tests/**/*.{mjs,mts}', 'gates/eslint/canary/**/*.{mjs,mts}'], linterOptions: { noInlineConfig: true }, rules: rules() },
  { files: ['**/*.mts'], languageOptions: { parser: typed } },
  { files: ['gates/tests/wait.{mjs,mts}', 'gates/eslint/canary/wait.{mjs,mts}'], rules: rules({ timers: false }) },
  { files: ['gates/tests/source-pins.test.{mjs,mts}', 'gates/eslint/canary/source-pins.test.{mjs,mts}'], rules: rules({ source: false }) },
];
