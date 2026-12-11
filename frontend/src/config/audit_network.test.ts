import { describe, expect, it } from "vitest";

import { explorerAddressUrl, explorerTxUrl, NETWORK, NETWORK_ID } from "./network";
import { PLANS } from "./plans";

// Security audit, area C (frontend). The links the app builds from data it
// does not control (a hash a provider returned, a payee read from a datum, an
// address a wallet reported) always lead to the explorer of preprod, whatever
// the data is. Each passes while that holds.

const EXPLORER = "https://preprod.cexplorer.io";

const hostile = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  " javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "//evil.example/x",
  "https://evil.example/x",
  "\\\\evil.example\\x",
  "@evil.example",
  "x@evil.example/",
  ":8443@evil.example",
  "../../../evil",
  "..%2f..%2f",
  "?next=https://evil.example",
  "#https://evil.example",
  "\thttps://evil.example",
  "\r\nLocation: https://evil.example",
  "%0d%0aLocation:%20https://evil.example",
  "<img src=x onerror=alert(1)>",
  '" onclick="alert(1)',
  "",
];

describe("audit: links to the explorer", () => {
  it("keep the explorer's scheme and host for any transaction hash", () => {
    for (const value of hostile) {
      const url = new URL(explorerTxUrl(value));
      expect(url.protocol, JSON.stringify(value)).toBe("https:");
      expect(url.origin, JSON.stringify(value)).toBe(EXPLORER);
      expect(url.username + url.password, JSON.stringify(value)).toBe("");
      expect(explorerTxUrl(value).startsWith(`${EXPLORER}/tx/`), JSON.stringify(value)).toBe(true);
    }
  });

  it("keep the explorer's scheme and host for any address", () => {
    for (const value of hostile) {
      const url = new URL(explorerAddressUrl(value));
      expect(url.protocol, JSON.stringify(value)).toBe("https:");
      expect(url.origin, JSON.stringify(value)).toBe(EXPLORER);
      expect(url.username + url.password, JSON.stringify(value)).toBe("");
      expect(
        explorerAddressUrl(value).startsWith(`${EXPLORER}/address/`),
        JSON.stringify(value),
      ).toBe(true);
    }
  });
});

describe("audit: the one network of the app", () => {
  it("is preprod, a test network, and so are the addresses the plans pay", () => {
    expect(NETWORK).toBe("preprod");
    expect(NETWORK_ID).toBe(0);
    for (const plan of PLANS) expect(plan.payee.startsWith("addr_test1"), plan.name).toBe(true);
  });
});
