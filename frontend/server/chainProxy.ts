// The server half of `VITE_PROVIDER=proxy`. It runs as a Cloudflare Pages
// Function (functions/api/chain/[[path]].ts), never in the page: the hosted
// app reads preprod through `/api/chain/<path>` on its own origin, and this
// forwards each request to Demeter's Blockfrost-compatible API with the key
// that only the server holds (the secret DEMETER_API_KEY). The bundle carries
// no key (OS-05 in docs/audit.md).
//
// It serves only what the app asks Blockfrost for, read from the code rather
// than from memory:
//
//   GET  blocks/latest                    the chain's time (useChain, off-chain state.ts)
//   GET  epochs/latest/parameters         protocol parameters and cost models (MeshJS TxBuilder)
//   GET  addresses/<addr>/utxos[/<unit>]  UTxOs of an address, all or of one unit (fetchAddressUTxOs, onesign.ts)
//   GET  txs/<hash>/utxos                 the outputs of a transaction (fetchUTxOs, history.ts)
//   GET  assets/<unit>/transactions       the history of an account's NFT (history.ts)
//   GET  accounts/<stake address>         whether a credential is registered (off-chain tx/account.ts)
//   GET  scripts/<hash>[/cbor|/json]      a reference script of a UTxO (MeshJS reads it with the UTxO)
//   POST tx/submit                        a signed transaction (submitTx), as CBOR bytes
//
// Anything else is answered 404 without reaching Demeter. The provider's own
// answers, errors included, go back with their status and body, so that the
// messages of lib/errors.ts read them as before. Neither the key nor
// Demeter's address is ever part of an answer, and nothing is logged.
//
// This module is self-contained (no imports): the Pages build bundles it as it is.

/** The network the proxy serves. The app runs on preprod only (config/network.ts). */
const NETWORK = "preprod";

/**
 * Demeter's Blockfrost-compatible API, the key being the first label of the
 * host: the same address as `demeterUrl` of off-chain/src/network.ts (a test
 * checks that they agree).
 */
export function upstreamBase(apiKey: string): string {
  return `https://${apiKey}.cardano-${NETWORK}.blockfrost-m1.demeter.run/api/v0`;
}

/** Where the app's requests arrive, on the page's own origin. */
export const PROXY_PREFIX = "/api/chain/";

/** A signed transaction is at most 16 KiB on preprod; twice that is refused. */
export const MAX_BODY_BYTES = 32 * 1024;

// The pieces of a path. Every address and stake address is a preprod one.
const ADDRESS = "addr_test1[0-9a-z]{20,200}";
const STAKE = "stake_test1[0-9a-z]{20,120}";
const UNIT = "[0-9a-f]{56,120}"; // policy id (56 hex) and asset name (up to 64 hex)
const TX_HASH = "[0-9a-f]{64}";
const SCRIPT_HASH = "[0-9a-f]{56}";

const path = (pattern: string) => new RegExp(`^${pattern}$`);

/** The paths the app reads, after `/api/chain/`. */
export const READ_PATHS: readonly RegExp[] = [
  path("blocks/latest"),
  path("epochs/latest/parameters"),
  path(`addresses/${ADDRESS}/utxos(?:/${UNIT})?`),
  path(`txs/${TX_HASH}/utxos`),
  path(`assets/${UNIT}/transactions`),
  path(`accounts/${STAKE}`),
  path(`scripts/${SCRIPT_HASH}(?:/cbor|/json)?`),
];

/** The one path the app posts to: the submission of a signed transaction. */
export const SUBMIT_PATH = "tx/submit";

/** The query parameters the app sends (MeshJS's pages, the history's order and count). */
const QUERY: Record<string, RegExp> = {
  page: /^[1-9][0-9]{0,4}$/,
  count: /^(?:[1-9][0-9]?|100)$/,
  order: /^(?:asc|desc)$/,
};

/** Demeter keys are made of these; anything else could change the host. */
const API_KEY = /^[A-Za-z0-9_-]{8,128}$/;

/** A JSON answer in Blockfrost's shape, which MeshJS and lib/errors.ts read. */
function answer(status: number, error: string, message: string): Response {
  return new Response(JSON.stringify({ status_code: status, error, message }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

const notServed = () => answer(404, "Not Found", "This path is not served here.");

/** The query of `url` if every parameter is one the app sends, else null. */
function allowedQuery(url: URL): string | null {
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    const pattern = QUERY[key];
    if (pattern === undefined || !pattern.test(value)) return null;
    kept.append(key, value);
  }
  const query = kept.toString();
  return query === "" ? "" : `?${query}`;
}

/** The body of `request`, or null when it is longer than MAX_BODY_BYTES. */
async function cappedBody(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return null;
  if (request.body === null) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** `text` with every copy of the key, and so of Demeter's address, blanked out. */
function withoutKey(text: string, apiKey: string): string {
  return text.split(apiKey).join("[hidden]");
}

/** What the proxy calls to reach Demeter: `fetch`, or a fake one in the tests. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Answer one request of the app: forward it to Demeter when it is one the app
 * makes, 404 otherwise.
 *
 * @param apiKey The Demeter key, from the server's secret DEMETER_API_KEY.
 */
export async function proxyChain(request: Request, apiKey: string, fetchUpstream: Fetch): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(PROXY_PREFIX)) return notServed();
  const subPath = url.pathname.slice(PROXY_PREFIX.length);

  const isRead = request.method === "GET" && READ_PATHS.some((pattern) => pattern.test(subPath));
  const isSubmit = request.method === "POST" && subPath === SUBMIT_PATH;
  if (!isRead && !isSubmit) return notServed();

  const query = allowedQuery(url);
  if (query === null) return notServed();
  if (isSubmit && query !== "") return notServed();

  if (!API_KEY.test(apiKey)) {
    return answer(503, "Service Unavailable", "The chain provider is not set up on this server.");
  }

  let init: RequestInit;
  if (isSubmit) {
    const body = await cappedBody(request);
    if (body === null) return answer(413, "Payload Too Large", "A transaction is never this large.");
    init = { method: "POST", headers: { "content-type": "application/cbor" }, body };
  } else {
    init = { method: "GET", headers: { accept: "application/json" } };
  }

  let upstream: Response;
  try {
    upstream = await fetchUpstream(`${upstreamBase(apiKey)}/${subPath}${query}`, init);
  } catch {
    // The failure's message could hold the address: none of it goes back.
    return answer(502, "Bad Gateway", "The chain provider could not be reached.");
  }

  const noBody = upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
  const body = noBody ? null : withoutKey(await upstream.text(), apiKey);
  return new Response(body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}
