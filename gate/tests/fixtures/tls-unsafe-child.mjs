// PACT-194 C3: prints only whether gh-app's tlsUnsafe holds for this process's real io:
// what Node trusts, NODE_OPTIONS and the command line's Node options. It prints nothing else.
import { realIo, tlsUnsafe } from '../../../pact/tools/gh-app.mjs';

process.stdout.write(String(tlsUnsafe(realIo({ credStore: {} }))));
