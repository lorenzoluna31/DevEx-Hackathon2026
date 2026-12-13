import { describe, expect, it } from "vitest";

import DEPLOYED from "../../../deployments/preprod.json";

import {
  explorerAddressUrl,
  explorerTxUrl,
  NETWORK,
  TUSDM,
  TUSDM_TEAM_KEY_HASH,
} from "@/config/network";
import { planById, planOfMerchant, PLANS } from "@/config/plans";

import { demeterUrl } from "@off-chain/network.js";

import { createProvider, readProviderSettings } from "./provider";
import { pathOf, routeOf, wayOf } from "./router";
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

  it("takes no key for the hosted app's proxy, and keeps none it is given", () => {
    expect(readProviderSettings({ VITE_PROVIDER: "proxy" })).toEqual({ kind: "proxy" });
    expect(readProviderSettings({ VITE_PROVIDER: " Proxy ", VITE_PROVIDER_API_KEY: "dmtr_abc" })).toEqual({
      kind: "proxy",
    });
  });
});

describe("createProvider", () => {
  type Axios = {
    defaults: { baseURL?: string; headers: Record<string, unknown> };
    getUri(config: { url: string }): string;
  };
  const axiosOf = (provider: unknown) => (provider as { _axiosInstance: Axios })._axiosInstance;

  it("reads the proxy on the page's own origin, and sends no key", () => {
    const axios = axiosOf(createProvider({ kind: "proxy" }, "https://onesign.pages.dev"));
    expect(axios.defaults.baseURL).toBe("https://onesign.pages.dev/api/chain");
    expect(JSON.stringify(axios.defaults.headers)).not.toContain("project_id");
    // MeshJS writes some paths with a leading slash: they stay under /api/chain.
    expect(axios.getUri({ url: "blocks/latest" })).toBe("https://onesign.pages.dev/api/chain/blocks/latest");
    expect(axios.getUri({ url: "/epochs/latest/parameters" })).toBe(
      "https://onesign.pages.dev/api/chain/epochs/latest/parameters",
    );
  });

  it("reads Demeter at the address that carries the key in its host", () => {
    const axios = axiosOf(createProvider({ kind: "demeter", apiKey: "dmtr_abc" }, "https://onesign.pages.dev"));
    expect(axios.defaults.baseURL).toBe(demeterUrl(NETWORK, "dmtr_abc"));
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
  it("maps each path to its page", () => {
    expect(routeOf("/", true)).toBe("home");
    expect(routeOf("/subscriptions", true)).toBe("subscriptions");
    expect(routeOf("/activity/", true)).toBe("activity");
    expect(routeOf("/business", true)).toBe("business");
    expect(routeOf("/subscribe", true)).toBe("subscribe");
    expect(routeOf("/start", true)).toBe("start");
    expect(routeOf("/nowhere", true)).toBe("home");
  });

  it("sends the paths of earlier versions somewhere that exists", () => {
    expect(routeOf("/merchant", true)).toBe("business");
    expect(routeOf("/security", true)).toBe("home");
  });

  it("has a playground in development only", () => {
    expect(routeOf("/playground", true)).toBe("playground");
    expect(routeOf("/playground", false)).toBe("home");
  });

  it("slides the next tab in from the right and an earlier one from the left", () => {
    expect(wayOf("home", "activity", false)).toBe("forward");
    expect(wayOf("business", "subscriptions", false)).toBe("back");
    // A page that is not a tab fades; a wallet card that flies, too.
    expect(wayOf("home", "subscribe", false)).toBe("fade");
    expect(wayOf("home", "subscriptions", true)).toBe("shared");
  });

  it("gives each page a path that leads back to it", () => {
    for (const route of ["home", "subscriptions", "activity", "business", "subscribe", "start", "playground"] as const) {
      expect(routeOf(pathOf(route), true)).toBe(route);
    }
  });
});
