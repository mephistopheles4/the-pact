// The canary's shared wait: the one file that may name a timer and write the wait. Never imported or run.
export async function until(check: () => unknown) { for (;;) { if (await check()) return; await new Promise(r => setTimeout(r, 10)); } }
export const elapsed = (start: number) => performance.now() - start;
