import { describe, expect, it } from "vitest";

import { recentRecipients } from "./recipients";

describe("recent recipients", () => {
  const paid = (counterparty: string | null) => ({ kind: "payment" as const, counterparty });

  it("lists whom the account paid, the latest first and each once", () => {
    const entries = [paid("addr_test1b"), { kind: "charge" as const, counterparty: "addr_test1m" }, paid("addr_test1a"), paid("addr_test1b")];
    expect(recentRecipients(entries, () => true)).toEqual(["addr_test1b", "addr_test1a"]);
  });

  it("leaves out what can no longer receive, and a payment to several", () => {
    const entries = [paid("addr_test1account"), paid(null), paid("addr_test1c")];
    expect(recentRecipients(entries, (address) => address !== "addr_test1account")).toEqual(["addr_test1c"]);
  });

  it("stops at a few", () => {
    const entries = ["a", "b", "c", "d"].map((end) => paid(`addr_test1${end}`));
    expect(recentRecipients(entries, () => true, 3)).toHaveLength(3);
  });
});
