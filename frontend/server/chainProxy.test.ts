import { describe, expect, it } from "vitest";

import { NETWORK } from "@/config/network";

import { demeterUrl } from "@off-chain/network.js";

import { type Fetch, MAX_BODY_BYTES, proxyChain, upstreamBase } from "./chainProxy";

// The Pages Function behind VITE_PROVIDER=proxy, with a fake `fetch` in place
// of Demeter: what it forwards, what it refuses, and that the key never comes
// back.

const KEY = "dmtr_blockfrost1testkeyabcdefghij";
const ORIGIN = "https://onesign.example";

const ADDRESS = "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3jcu5d8ps7zex2k2xt3uqxgjqnnj83ws8lhrn648jjxtwq2ytjqp";
const SCRIPT_ADDRESS = "addr_test1wzj9tgq4u0a3a8m2v8w8u9qp0d6cgc8v6l7ex4v0rx8ey2gqxkh6f";
const STAKE = "stake_test17rphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gtcljw6kf";
const UNIT = `${"ab".repeat(28)}${"4f6e655369676e"}`;
const TX = "cd".repeat(32);
const SCRIPT = "ef".repeat(28);

type Call = { url: string; init: RequestInit };

/** A fake Demeter: records each call and answers with `reply`. */
function fakeDemeter(reply: (url: string) => Response | Promise<Response> = () => Response.json({ ok: true })) {
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, init });
    return reply(url);
  };
  return { calls, fetch };
}

function get(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, { headers });
}

/** The paths the app requests (server/chainProxy.ts lists where each comes from). */
const APP_READS = [
  "blocks/latest",
  "epochs/latest/parameters",
  `addresses/${ADDRESS}/utxos?page=1`,
  `addresses/${SCRIPT_ADDRESS}/utxos/${UNIT}?page=2`,
  `txs/${TX}/utxos`,
  `assets/${UNIT}/transactions?order=desc&count=25`,
  `accounts/${STAKE}`,
  `scripts/${SCRIPT}`,
  `scripts/${SCRIPT}/cbor`,
  `scripts/${SCRIPT}/json`,
];

describe("the chain proxy", () => {
  it("forwards to Demeter's address for preprod, the one the off-chain library uses", async () => {
    expect(upstreamBase(KEY)).toBe(demeterUrl(NETWORK, KEY));
    const demeter = fakeDemeter();
    const response = await proxyChain(get("/api/chain/blocks/latest"), KEY, demeter.fetch);
    expect(response.status).toBe(200);
    expect(demeter.calls).toHaveLength(1);
    expect(demeter.calls[0]!.url).toBe(`${demeterUrl(NETWORK, KEY)}/blocks/latest`);
    expect(demeter.calls[0]!.init.method).toBe("GET");
  });

  it("serves every path the app reads, with its query", async () => {
    for (const path of APP_READS) {
      const demeter = fakeDemeter();
      const response = await proxyChain(get(`/api/chain/${path}`), KEY, demeter.fetch);
      expect(response.status, path).toBe(200);
      expect(demeter.calls[0]?.url, path).toBe(`${demeterUrl(NETWORK, KEY)}/${path}`);
    }
  });

  it("answers 404, without reaching Demeter, for anything the app does not ask", async () => {
    const refused: Request[] = [
      get("/api/chain/"),
      get("/api/chain/blocks/123"),
      get(`/api/chain/txs/${TX}`),
      get(`/api/chain/txs/${TX}/metadata`),
      get("/api/chain/epochs/400/parameters"),
      get("/api/chain/network"),
      get("/api/chain/pools"),
      get(`/api/chain/addresses/${ADDRESS}/transactions`),
      get(`/api/chain/assets/${UNIT}/addresses`),
      // A mainnet address, and a path that tries to climb out.
      get(`/api/chain/addresses/addr1${ADDRESS.slice(10)}/utxos`),
      get("/api/chain/blocks/latest/../../../health"),
      get("/api/chain/blocks%2Flatest"),
      // A query the app never sends.
      get("/api/chain/blocks/latest?foo=1"),
      get(`/api/chain/assets/${UNIT}/transactions?order=desc&count=1000`),
      get(`/api/chain/addresses/${ADDRESS}/utxos?page=-1`),
      // The wrong method for a path, and methods the app never uses.
      new Request(`${ORIGIN}/api/chain/blocks/latest`, { method: "POST", body: "{}" }),
      get("/api/chain/tx/submit"),
      new Request(`${ORIGIN}/api/chain/tx/submit`, { method: "PUT", body: "00" }),
      new Request(`${ORIGIN}/api/chain/blocks/latest`, { method: "DELETE" }),
      new Request(`${ORIGIN}/api/chain/blocks/latest`, { method: "OPTIONS" }),
      // Script evaluation runs in the page (MeshJS's offline evaluator).
      new Request(`${ORIGIN}/api/chain/utils/txs/evaluate/utxos`, { method: "POST", body: "{}" }),
      get("/somewhere/else"),
    ];
    for (const request of refused) {
      const demeter = fakeDemeter();
      const response = await proxyChain(request, KEY, demeter.fetch);
      const where = `${request.method} ${request.url}`;
      expect(response.status, where).toBe(404);
      expect(demeter.calls, where).toHaveLength(0);
    }
  });

  it("submits a transaction as the CBOR bytes it was given", async () => {
    const demeter = fakeDemeter(() => Response.json(TX));
    const bytes = new Uint8Array([0x84, 0xa4, 0x00, 0x81, 0x82]);
    const response = await proxyChain(
      new Request(`${ORIGIN}/api/chain/tx/submit`, {
        method: "POST",
        headers: { "content-type": "application/cbor" },
        body: bytes,
      }),
      KEY,
      demeter.fetch,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toBe(TX);
    const { url, init } = demeter.calls[0]!;
    expect(url).toBe(`${demeterUrl(NETWORK, KEY)}/tx/submit`);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/cbor" });
    expect([...(init.body as Uint8Array)]).toEqual([...bytes]);
  });

  it("refuses a body longer than any transaction", async () => {
    const demeter = fakeDemeter();
    const response = await proxyChain(
      new Request(`${ORIGIN}/api/chain/tx/submit`, {
        method: "POST",
        headers: { "content-type": "application/cbor" },
        body: new Uint8Array(MAX_BODY_BYTES + 1),
      }),
      KEY,
      demeter.fetch,
    );
    expect(response.status).toBe(413);
    expect(demeter.calls).toHaveLength(0);
  });

  it("hands the provider's errors back as they are, status and body", async () => {
    const refusal = {
      status_code: 400,
      error: "Bad Request",
      message: '"transaction submit error ShelleyTxValidationError ... (OutsideValidityIntervalUTxO ...)"',
    };
    const demeter = fakeDemeter(() => Response.json(refusal, { status: 400 }));
    const response = await proxyChain(
      new Request(`${ORIGIN}/api/chain/tx/submit`, { method: "POST", body: new Uint8Array([0x84]) }),
      KEY,
      demeter.fetch,
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual(refusal);

    const missing = fakeDemeter(() =>
      Response.json({ status_code: 404, error: "Not Found", message: "The requested component has not been found." }, { status: 404 }),
    );
    const notFound = await proxyChain(get(`/api/chain/assets/${UNIT}/transactions?order=desc&count=25`), KEY, missing.fetch);
    expect(notFound.status).toBe(404);
    expect(await notFound.text()).toContain('"status_code":404');
  });

  it("never gives the key, or Demeter's address, back", async () => {
    // A provider that echoes the address it was called at.
    const echo = fakeDemeter((url) => new Response(`no route for ${url}`, { status: 502 }));
    const echoed = await proxyChain(get("/api/chain/blocks/latest"), KEY, echo.fetch);
    const echoedText = await echoed.text();
    expect(echoed.status).toBe(502);
    expect(echoedText).not.toContain(KEY);

    // A provider that cannot be reached: the failure names the address.
    const down: Fetch = async (url) => {
      throw new TypeError(`fetch failed: ${url}`);
    };
    const failed = await proxyChain(get("/api/chain/blocks/latest"), KEY, down);
    const failedText = await failed.text();
    expect(failed.status).toBe(502);
    expect(failedText).not.toContain(KEY);
    expect(failedText).not.toContain("demeter");

    for (const response of [echoed, failed]) {
      expect(JSON.stringify([...response.headers])).not.toContain(KEY);
    }
  });

  it("says it is not set up, without reaching Demeter, when the server has no key", async () => {
    for (const key of ["", "   ", "evil.example/", "short"]) {
      const demeter = fakeDemeter();
      const response = await proxyChain(get("/api/chain/blocks/latest"), key, demeter.fetch);
      expect(response.status, JSON.stringify(key)).toBe(503);
      expect(demeter.calls).toHaveLength(0);
    }
  });

  it("forwards none of the page's headers", async () => {
    const demeter = fakeDemeter();
    await proxyChain(
      get("/api/chain/blocks/latest", { cookie: "session=1", authorization: "Bearer x", project_id: "other" }),
      KEY,
      demeter.fetch,
    );
    expect(demeter.calls[0]!.init.headers).toEqual({ accept: "application/json" });
  });
});
