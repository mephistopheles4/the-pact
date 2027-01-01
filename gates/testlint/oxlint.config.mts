// The gate tests' hygiene rules (PACT-319): ESLint's own no-restricted-* rules, run by Oxlint, over gates/tests. A test
// waits for the event, not for a time, and checks what the code does, not how its source is worded ("Writing a gate test"
// in docs/agents/gate-tests.md). gates/testlint/check.mts runs this after the suite in CI's gate job and never fixes a file.
// Strings and comments are not code to a linter, so a program a test writes for a child process is not read.
// gates/tests/wait.mts alone may name a timer and write the wait; gates/tests/source-pins.test.mts alone may read
// shipped code as text, each test in it a pin with its reason above it, for the owner to approve. A test file that is not on
// program-files.txt may not import a module that starts programs (PACT-517); what the text doesn't show, such as a
// program our own code starts, gates/tests/program-starts.mts refuses as the test runs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIST, parseProgramFiles } from './program-files.mts';

const NEXT = {
  timer: "wait for what you check with until from gates/tests/wait.mts; for the product's own times, a mocked clock (t.mock.timers), set before the code takes its timers.",
  stopwatch: 'count the work (entries read, calls, parses) instead of timing it, or wait for the event with until.',
  limit: "assert order, a cause, or a count of work, not a duration; a hang is ended by until's one deadline.",
  timeout: 'drop the timeout, or give one of at least 60 s that only ends a hang; to test a product limit, hand the product its own shorter setting and wait for its refusal.',
  copy: 'import until from gates/tests/wait.mts instead of writing a copy.',
  source: 'run the code and check what it does; a copy that must agree with its source, or a property no run can show, goes in gates/tests/source-pins.test.mts as a pin with its reason, for the owner to approve.',
  program: `hand the code a stand-in for the program, in this process; a test that is about the program itself goes in a file that is on ${LIST}.`,
};
const say = (rule: keyof typeof NEXT, what: string) => `test-hygiene/${rule}: ${what}. NEXT: ${NEXT[rule]}`;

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

// A cast is a node of its own to a selector, so `(globalThis as any).setTimeout` is no member of globalThis. The two
// helpers below take a node as it stands or under one or two casts; two is `as unknown as T`.
const CAST = ':matches(TSAsExpression, TSSatisfiesExpression, TSNonNullExpression)';
const HIDDEN = ['.expression', '.expression.expression'];
/**
 * An attribute test on the node a path of fields leads to. A space separates fields, and each may hold a cast:
 * at('callee object', "name='Date'") takes `(Date as any).now()`. A dot stays inside one field, as in 'arguments.0'.
 * `depths` is what may stand between a field and its node; HIDDEN alone asks for a cast.
 */
const at = (path: string, test: string, depths = ['', ...HIDDEN]) => {
  const paths = path.split(' ').reduce((all, field) => all.flatMap(p => depths.map(d => `${p}${field}${d}.`)), ['']);
  return `:matches(${paths.map(p => `[${p}${test}]`).join(', ')})`;
};
/** `child` directly under `parent`, or with casts between them; `field` is the parent's field that holds it, such as '.object'. */
const down = (parent: string, child: string, field = '') =>
  `:matches(${parent} > ${child}${field}, ${parent} > ${CAST}${field} > ${child}, ${parent} > ${CAST}${field} > ${CAST} > ${child})`;

/** The properties above where a cast, on the object or on the property's name, hides them from no-restricted-properties. */
const castSyntax = [...timerProps, ...stopwatchProps].flatMap(({ object, property, message }) => {
  const from = (field: string, depths?: string[]) => at(field, `name='${object}'`, depths);
  const named = (field: string, depths?: string[]) => `:matches(${at(field, `name='${property}'`, depths)}, ${at(field, `value='${property}'`, depths)}, ${at(field, `quasis.0.value.cooked='${property}'`, depths)})`;
  const source = (depths?: string[]) => `:matches(VariableDeclarator${from('init', depths)}, :matches(AssignmentExpression, AssignmentPattern)${from('right', depths)})`;
  return [
    { selector: `MemberExpression:matches(${from('object', HIDDEN)}${named('property')}, ${from('object', [''])}${named('property', HIDDEN)})`, message },
    { selector: `:matches(${source(HIDDEN)} > ObjectPattern > Property${named('key')}, ${source([''])} > ObjectPattern > Property${named('key', HIDDEN)})`, message },
  ];
});
// Node drops a type-only declaration and runs the real timer, but to no-restricted-globals the name is then the file's own.
const TIMER_ID = `name=/^(${TIMER_NAMES.join('|')})$/`;
const typeOnlySyntax = [
  { selector: `:matches(VariableDeclaration[declare=true] > VariableDeclarator, TSDeclareFunction, ClassDeclaration[declare=true], TSInterfaceDeclaration, TSTypeAliasDeclaration, TSModuleDeclaration, TSEnumDeclaration, TSImportEqualsDeclaration)[id.${TIMER_ID}]`, message: say('timer', "a type that takes a timer's name") },
  { selector: `VariableDeclaration[declare=true] > VariableDeclarator > :matches(ObjectPattern, ArrayPattern).id Identifier[${TIMER_ID}]`, message: say('timer', "a type that takes a timer's name") },
  { selector: `:matches(ImportDeclaration[importKind='type'] > *, ImportSpecifier[importKind='type'])[local.${TIMER_ID}]`, message: say('timer', "a type that takes a timer's name") },
];
/**
 * The modules that start a program, each as a test writes it in its import, a path such as '../service/main.mts' too. A repo
 * whose tests start a browser or a service through another module adds that module here, and its start calls to the hook,
 * which counts child_process's alone.
 */
const STARTERS = ['child_process'];
const STARTER_MODULE = `/^(node:)?(${STARTERS.map(s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})$/`;
const starterImports = STARTERS.flatMap(name => [name, `node:${name}`]).map(name => ({ name, message: say('program', `the ${name} module`) }));
const starterSyntax = [
  { selector: `CallExpression:matches(${at('callee', "name='require'")}, ${at('callee', "property.name='getBuiltinModule'")})${at('arguments.0', `value=${STARTER_MODULE}`)}`, message: say('program', 'a module that starts programs') },
  { selector: `ImportExpression${at('source', `value=${STARTER_MODULE}`)}`, message: say('program', 'a module that starts programs') },
];
const timerSyntax = [
  { selector: `CallExpression${at('callee', "name='require'")}${at('arguments.0', `value=${TIMERS_MODULE}`)}`, message: say('timer', 'the timers module') },
  { selector: `ImportExpression${at('source', `value=${TIMERS_MODULE}`)}`, message: say('timer', 'the timers module') },
];
const stopwatchSyntax = [
  { selector: `MemberExpression[property.name='now']${at('object', "name='Date'")}:not(CallExpression > MemberExpression.callee, CallExpression > ${CAST}.callee > MemberExpression, CallExpression > ${CAST}.callee > ${CAST} > MemberExpression)`, message: say('stopwatch', 'Date.now handed on uncalled') },
];
const clockRead = (side: string) => `${at(`${side} callee`, "property.name='now'")}${at(`${side} callee object`, "name='Date'")}`;
const limitSyntax = [
  { selector: `BinaryExpression[operator=/^[<>]=?$/]:matches(${clockRead('left')}, ${clockRead('right')})`, message: say('limit', 'a clock read compared') },
  { selector: `BinaryExpression[operator='-']${clockRead('left')}${at('right', 'type=/^(Identifier|MemberExpression|CallExpression)$/')}`, message: say('limit', 'a clock read taken from another') },
];
const SPAWNS = 'spawnSync|execFileSync|execSync|spawn|execFile|exec|fork';
const TIMED_CALL = `CallExpression:matches(${at('callee', `name=/^(${SPAWNS}|test|it|describe)$/`)}, ${at('callee', `property.name=/^(${SPAWNS})$/`)})`;
const timeoutSyntax = [
  { selector: `${down(TIMED_CALL, 'ObjectExpression')} > Property[key.name='timeout']${at('value', 'value<60000')}`, message: say('timeout', 'a timeout under 60 s') },
];
const copySyntax = [
  { selector: ':matches(FunctionDeclaration, VariableDeclarator)[id.name=/^(until|untilEnded|comes)$/]', message: say('copy', 'a copy of the shared wait') },
];
// A read of the repository's own JavaScript, rooted at REPO, GATE or this file's URL, never a test's copy of it,
// matched where it is read: a string method called on it, or the text handed to a regular expression or an assert.
// A read copied into a fixture is not a finding. A read kept in a name and matched later is a blind spot of selectors.
const SHIPPED_READ = `CallExpression${at('callee', "name='readFileSync'")}:has(Literal[value=/\\.m?[jt]s$/]):has(:matches(Identifier[name=/^(REPO|GATE)$/], MetaProperty)):not(:has(Literal[value='tests']:not(TSLiteralType > Literal)))`;
const TEXT_METHOD = `CallExpression${at('callee', 'property.name=/^(match|matchAll|includes|indexOf|search|startsWith|endsWith|split)$/')}`;
const TEXT_TAKER = `CallExpression${at('callee', 'property.name=/^(test|exec|match|doesNotMatch)$/')}`;
const sourceSyntax = [
  { selector: down(down(TEXT_METHOD, 'MemberExpression', '.callee'), SHIPPED_READ, '.object'), message: say('source', 'shipped code read as text and matched') },
  { selector: down(TEXT_TAKER, SHIPPED_READ), message: say('source', 'shipped code read as text and matched') },
];

// The shared wait (timers off) may name a timer, read the clock and write the wait; it keeps the timeout and source rules. The
// program rule (programs on) is for test files: what a helper starts, the hook sees.
const rules = ({ timers = true, source = true, programs = false } = {}) => ({
  'eslint-js/no-restricted-globals': timers ? ['error', ...timerGlobals] : 'off',
  'eslint-js/no-restricted-imports': ['error', { paths: [...(timers ? timerImports : []), ...(programs ? starterImports : [])] }],
  'eslint-js/no-restricted-properties': timers ? ['error', ...timerProps, ...stopwatchProps] : 'off',
  'eslint-js/no-restricted-syntax': ['error', ...(timers ? [...castSyntax, ...typeOnlySyntax, ...timerSyntax, ...copySyntax, ...stopwatchSyntax, ...limitSyntax] : []), ...timeoutSyntax, ...(source ? sourceSyntax : []), ...(programs ? starterSyntax : [])],
});

// Every rule but the program one holds in every file check.mts names. That one holds in each test file that is not on
// program-files.txt. Each other exemption is one file in gates/tests, and the canary's copy of it,
// which sits under a gates/tests of its own so that these same patterns are the ones it tries.
export default {
  plugins: [],
  categories: { correctness: 'off' },
  // ESLint's rules under Oxlint: Oxlint has no no-restricted-syntax of its own, and its own versions of the other three put our
  // message in another field.
  jsPlugins: [{ name: 'eslint-js', specifier: 'oxlint-plugin-eslint' }],
  // An eslint-disable comment does nothing. Oxlint has no such setting for its own, so check.mts refuses both.
  options: { respectEslintDisableDirectives: false },
  rules: rules(),
  overrides: [
    { files: ['**/gates/tests/wait.mts'], rules: rules({ timers: false }) },
    { files: ['**/gates/tests/*.test.{mts,mjs}'], rules: rules({ programs: true }) },
    { files: [...parseProgramFiles(readFileSync(join(import.meta.dirname, 'program-files.txt'), 'utf8')).keys()].map(f => `**/gates/tests/${f}`), rules: rules() },
    { files: ['**/gates/tests/source-pins.test.mts'], rules: rules({ source: false, programs: true }) },
  ],
};
