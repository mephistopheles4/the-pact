// Compares the real value with the cleaner's, and prints only the form: anything unknown shows as a and 9.
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { pidDomain } from '../pact/tools/cleaner.mts';
const { pidDomain: real, named } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
console.log('file named for its pid:', named);
console.log('equals the cleaner\'s:', real === pidDomain('darwin'));
if (typeof real !== 'string') console.log('type:', typeof real);
else {
  const h = hostname();
  console.log('host name has capitals:', h !== h.toLowerCase());
  const mask = (s: string) => s.replace(/[A-Z]/g, 'A').replace(/[a-z]/g, 'a').replace(/[0-9]/g, '9');
  console.log('form:', real.split(':').map(p => p === 'darwin' ? p : p === h && h !== h.toLowerCase() ? '<host name>' : p === h.toLowerCase() ? '<host name, lower case>' : `unknown ${mask(p)}`).join(':'));
}
