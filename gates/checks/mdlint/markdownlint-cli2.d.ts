// The two entry points gates/checks/mdlint/check.mjs imports from markdownlint-cli2, which
// ships no types. Declared here so the type check reads the same whether or not
// gates/checks/node_modules is installed.
declare module 'markdownlint-cli2' {
  export function main(params: {
    directory: string;
    argv: string[];
    noGlobs?: boolean;
    noImport?: boolean;
    optionsOverride?: Record<string, unknown>;
    logMessage?: (s: string) => void;
    logError?: (s: string) => void;
  }): Promise<number>;
}
declare module 'markdownlint-cli2/parsers/jsonc' {
  const parse: (text: string) => any;
  export default parse;
}
