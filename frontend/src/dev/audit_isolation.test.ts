import { describe, expect, it } from "vitest";

// Security audit, area C (frontend). What the sources of the app import and
// touch, read as text like `isolation.test.ts` does. Each check passes while
// the app keeps away from what it names: the Node-only and secret-bearing
// modules of the off-chain library, the sample data, and the ways a page
// runs text as code or takes input from its address.

const sources = import.meta.glob<string>("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const isTest = (path: string) => /\.test\.tsx?$/.test(path);
/** Every source that can end up in a bundle: no test, and not this directory. */
const app = Object.entries(sources).filter(([path]) => path.startsWith("../") && !isTest(path));
/** The same, with the development page and its sample data. */
const shipped = Object.entries(sources).filter(([path]) => !isTest(path));

/** The module specifiers a source imports, statically or with `import()`. */
function importsOf(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s+["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.push(match[1] as string);
  }
  return found;
}

const offenders = (
  files: [string, string][],
  bad: (specifier: string, path: string) => boolean,
): string[] =>
  files.flatMap(([path, source]) =>
    importsOf(source)
      .filter((specifier) => bad(specifier, path))
      .map((specifier) => `${path} -> ${specifier}`),
  );

describe("audit: what the app imports", () => {
  it("is read from the sources by this test", () => {
    expect(app.length).toBeGreaterThan(50);
    expect(importsOf(sources["../lib/tx.ts"] ?? "")).toContain("@off-chain/wait.js");
    expect(importsOf(sources["../App.tsx"] ?? "")).toContain("@/dev/Playground");
  });

  it("never the Node-only modules of the off-chain library, nor its test support", () => {
    // node.ts and wallets.ts read .env files and mnemonics; cli.ts and index.ts
    // pull them in; sign.ts holds keys; testing/ makes wallets from mnemonics.
    const forbidden = /^@off-chain\/(node|wallets|cli|index|sign|testing\/.+)(\.js|\.ts)?$/;
    expect(offenders(shipped, (specifier) => forbidden.test(specifier))).toEqual([]);
    // And never the off-chain package by a relative path that skips the alias.
    expect(offenders(shipped, (specifier) => /off-chain\/(src|dist)\//.test(specifier))).toEqual([]);
  });

  it("no Node built-in, no dotenv, no browser automation", () => {
    const forbidden = /^(node:.+|fs|path|child_process|os|dotenv(\/.+)?|puppeteer(-core)?)$/;
    expect(offenders(shipped, (specifier) => forbidden.test(specifier))).toEqual([]);
  });

  it("nothing of src/dev from outside it, but the playground of a development build", () => {
    const fromDev = offenders(app, (specifier) => /(^@\/dev(\/|$))|((^|\/)dev\/)/.test(specifier));
    expect(fromDev).toEqual(["../App.tsx -> @/dev/Playground"]);
    expect(sources["../App.tsx"]).toMatch(
      /import\.meta\.env\.DEV\s*\?\s*lazy\(\(\) => import\("@\/dev\/Playground"\)\)\s*:\s*null/,
    );
  });

  it("the deployment record and nothing else from outside the two source trees", () => {
    const outside = offenders(shipped, (specifier) => /^(\.\.\/){2,}/.test(specifier)).filter(
      (entry) => !entry.endsWith("-> ../../../deployments/preprod.json"),
    );
    expect(outside).toEqual([]);
  });
});

describe("audit: what the app's own code never does", () => {
  const using = (pattern: RegExp, files = shipped): string[] =>
    files.filter(([, source]) => pattern.test(source)).map(([path]) => path).sort();

  it("writes no markup from text, and runs no text as code", () => {
    expect(
      using(
        /dangerouslySetInnerHTML|\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write|\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*["'`]|setInterval\s*\(\s*["'`]|srcdoc/i,
      ),
    ).toEqual([]);
  });

  it("opens no window, posts no message and listens for none", () => {
    expect(using(/window\.open\s*\(|\.postMessage\s*\(|addEventListener\(\s*["']message["']/)).toEqual([]);
  });

  it("reads nothing from the query string, the fragment, the referrer or a cookie", () => {
    expect(
      using(/location\.(search|hash|href)|URLSearchParams|searchParams|document\.referrer|document\.cookie|window\.name/),
    ).toEqual([]);
  });

  it("keeps things in localStorage alone, from four modules, under five keys", () => {
    expect(using(/sessionStorage|indexedDB|caches\.open/)).toEqual([]);
    expect(using(/localStorage/)).toEqual([
      "../hooks/useTheme.ts",
      "../hooks/useWallet.tsx",
      "../i18n/index.tsx",
      "../lib/accounts.ts",
    ]);
    const keys = shipped
      .flatMap(([, source]) => [...source.matchAll(/["'](onesign\.[a-z0-9.]+)["']/g)])
      .map((match) => match[1] as string);
    expect([...new Set(keys)].sort()).toEqual([
      "onesign.accounts.v1",
      "onesign.creating.v1",
      "onesign.locale",
      "onesign.theme",
      "onesign.wallet",
    ]);
  });

  it("reads the build's environment in three places, and its provider key in one", () => {
    expect(using(/import\.meta\.env/)).toEqual(["../App.tsx", "../hooks/useChain.tsx", "../lib/router.ts"]);
    expect(using(/process\.env/)).toEqual([]);
  });

  it("asks a wallet for a signature of a transaction, and for nothing else it could sign", () => {
    // CIP-30 `signData` signs arbitrary bytes with a payment or stake key, and
    // `submitTx` would send through the wallet: the app uses neither.
    expect(using(/\.signData\s*\(|\.submitTx\s*\(|getCollateral\s*\(/)).toEqual([]);
    expect(using(/\.signTx\s*\(/)).toEqual([]);
    expect(using(/\.sign\(\{\s*signers:/)).toEqual(["../lib/tx.ts"]);
  });
});
