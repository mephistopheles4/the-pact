// PACT-194 C3: prints only whether gh-app's tlsUnsafe holds for this process's real io:
// what Node trusts, NODE_OPTIONS and the command line's Node options. It prints nothing else.
// With `sets-only`, it reads its own Node options as none, so only the trust sets decide.
import { realIo, tlsUnsafe } from '../../../pact/tools/gh-app.mjs';

const io = realIo({ credStore: {} });
if (process.argv[2] === 'sets-only') io.execArgv = [];
process.stdout.write(String(tlsUnsafe(io)));
