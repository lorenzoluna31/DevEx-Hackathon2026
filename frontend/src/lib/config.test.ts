import { describe, expect, it } from "vitest";

import DEPLOYED from "../../../deployments/preprod.json";

import { ATTACK_IDS, ATTACKS, CHEATS } from "@/config/attacks";
import {
  explorerAddressUrl,
  explorerTxUrl,
  NETWORK,
  TUSDM,
  TUSDM_TEAM_KEY_HASH,
} from "@/config/network";
import { planById, planOfMerchant, PLANS } from "@/config/plans";
import { en } from "@/i18n/en";
import { es } from "@/i18n/es";

import { demeterUrl } from "@off-chain/network.js";

import { readProviderSettings } from "./provider";
import { pathOf, routeOf } from "./router";
import { paymentKeyHashOf } from "./wallet";

describe("the demo's plans", () => {
  it("names each merchant by the key that owns the address it is paid at", () => {
    expect(PLANS).toHaveLength(2);
    for (const plan of PLANS) {
      expect(paymentKeyHashOf(plan.payee), plan.name).toBe(plan.merchantKeyHash);
      expect(plan.payee.startsWith("addr_test1"), plan.name).toBe(true);
      expect(plan.amount > 0n && plan.periodMs >= 60_000, plan.name).toBe(true);
    }
  });

  it("gives each plan its own merchant, so a permission names one plan", () => {
    expect(new Set(PLANS.map((plan) => plan.merchantKeyHash)).size).toBe(PLANS.length);
    const [first] = PLANS;
    expect(planOfMerchant(first!.merchantKeyHash)).toBe(first);
    expect(planOfMerchant("00".repeat(28))).toBeUndefined();
    expect(planById(first!.id)).toBe(first);
    expect(planById(null)).toBeUndefined();
  });

  it("uses generic names: no real company is named", () => {
    expect(PLANS.map((plan) => plan.name)).toEqual(["Demo API Pro", "Demo Analytics"]);
  });

  it("offers the terms the demo account on preprod agreed to", () => {
    // Each permission the deployment record lists for a merchant of the demo
    // is that merchant's plan: same payee, same amount, same period, in tUSDM.
    const recorded = DEPLOYED.permissions.filter(
      (permission) => planOfMerchant(permission.puller) !== undefined,
    );
    expect(recorded.length).toBeGreaterThan(0);
    for (const permission of recorded) {
      const plan = planOfMerchant(permission.puller)!;
      expect(permission.payee, plan.name).toBe(plan.payee);
      expect(BigInt(permission.amount), plan.name).toBe(plan.amount);
      expect(permission.periodMs, plan.name).toBe(plan.periodMs);
      expect(permission.asset.policyId, plan.name).toBe(TUSDM.policyId);
    }
  });
});

describe("the test token", () => {
  it("is the tUSDM of the deployment record: the same team key, the same policy", () => {
    expect(TUSDM_TEAM_KEY_HASH).toBe(DEPLOYED.tusdm.teamKeyHash);
    expect(TUSDM.policyId).toBe(DEPLOYED.tusdm.policyId);
    expect(TUSDM.assetName).toBe(DEPLOYED.tusdm.assetName);
  });
});

describe("the attacks of the security view", () => {
  it("lists the fifteen attacks of docs/security.md, in order", () => {
    expect(ATTACKS.map((attack) => attack.number)).toEqual(
      Array.from({ length: 15 }, (_, index) => index + 1),
    );
    expect(ATTACKS.map((attack) => attack.id)).toEqual([...ATTACK_IDS]);
  });

  it("names the ledger rule wherever the ledger refused", () => {
    for (const attack of ATTACKS) {
      expect(attack.refusedBy.length, attack.id).toBeGreaterThan(0);
      expect(attack.ledgerRule !== undefined, attack.id).toBe(attack.refusedBy.includes("ledger"));
    }
  });

  it("has words for every attack and every cheat, in both languages", () => {
    for (const t of [es, en]) {
      for (const { id } of ATTACKS) {
        expect(t.security.attacks[id].attack.length, id).toBeGreaterThan(10);
        expect(t.security.attacks[id].rule.length, id).toBeGreaterThan(10);
      }
      for (const { id } of CHEATS) expect(t.security.cheat.buttons[id].length).toBeGreaterThan(5);
    }
  });
});

describe("the explorer", () => {
  it("links a transaction and an address on preprod", () => {
    expect(explorerTxUrl("ab".repeat(32))).toBe(
      `https://preprod.cexplorer.io/tx/${"ab".repeat(32)}`,
    );
    expect(explorerAddressUrl("addr_test1xyz")).toBe(
      "https://preprod.cexplorer.io/address/addr_test1xyz",
    );
  });
});

describe("readProviderSettings", () => {
  it("defaults to Demeter, the provider of the off-chain CLI", () => {
    expect(readProviderSettings({ VITE_PROVIDER_API_KEY: "dmtr_abc" })).toEqual({
      kind: "demeter",
      apiKey: "dmtr_abc",
    });
  });

  it("reads the provider's name whatever its case and the spaces around it", () => {
    expect(
      readProviderSettings({ VITE_PROVIDER: " Blockfrost ", VITE_PROVIDER_API_KEY: " preprodKey " }),
    ).toEqual({ kind: "blockfrost", apiKey: "preprodKey" });
  });

  it("says what is missing instead of making a provider that cannot work", () => {
    expect(readProviderSettings({})).toEqual({ problem: "missingKey", kind: "demeter" });
    expect(readProviderSettings({ VITE_PROVIDER: "demeter", VITE_PROVIDER_API_KEY: "  " })).toEqual({
      problem: "missingKey",
      kind: "demeter",
    });
    expect(readProviderSettings({ VITE_PROVIDER: "ogmios", VITE_PROVIDER_API_KEY: "k" })).toEqual({
      problem: "unknownProvider",
      value: "ogmios",
    });
  });

  it("refuses a Blockfrost key of another network", () => {
    expect(
      readProviderSettings({ VITE_PROVIDER: "blockfrost", VITE_PROVIDER_API_KEY: "mainnetKey" }),
    ).toEqual({ problem: "wrongNetwork", kind: "blockfrost" });
  });
});

describe("the provider key", () => {
  it("sits in the hostname of Demeter's address for preprod", () => {
    expect(demeterUrl(NETWORK, "dmtr_abc")).toBe(
      "https://dmtr_abc.cardano-preprod.blockfrost-m1.demeter.run/api/v0",
    );
  });
});

describe("routes", () => {
  it("maps each path to its view", () => {
    expect(routeOf("/", true)).toBe("wallet");
    expect(routeOf("/merchant", true)).toBe("merchant");
    expect(routeOf("/security/", true)).toBe("security");
    expect(routeOf("/nowhere", true)).toBe("wallet");
  });

  it("has a playground in development only", () => {
    expect(routeOf("/playground", true)).toBe("playground");
    expect(routeOf("/playground", false)).toBe("wallet");
  });

  it("gives each view a path that leads back to it", () => {
    for (const route of ["wallet", "merchant", "security", "playground"] as const) {
      expect(routeOf(pathOf(route), true)).toBe(route);
    }
  });
});
