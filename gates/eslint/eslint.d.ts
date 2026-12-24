// The part of eslint that gates/eslint/check.mjs uses, so the type check passes before gates/node_modules is fetched.
declare module 'eslint' {
  type Results = { filePath: string; messages: { line: number; ruleId: string | null; message: string }[] }[];
  export class ESLint {
    constructor(options: { cwd: string; overrideConfigFile: string; fix: boolean; warnIgnored: boolean });
    lintFiles(patterns: string[]): Promise<Results>;
    lintText(code: string, options: { filePath: string }): Promise<Results>;
  }
}
