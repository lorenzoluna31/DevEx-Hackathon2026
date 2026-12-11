import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE, LOCALES, MESSAGES } from "./index";

type Tree = { [key: string]: Tree | string | ((...args: never[]) => unknown) };

/** Every path of a dictionary, with the kind of what is at its end. */
function shape(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "object" && value !== null
      ? shape(value as Tree, `${prefix}${key}.`)
      : [`${prefix}${key}:${typeof value}`],
  );
}

describe("the dictionaries", () => {
  it("hold the same entries in every language", () => {
    const [first, ...rest] = LOCALES.map((locale) => shape(MESSAGES[locale] as unknown as Tree).sort());
    for (const other of rest) expect(other).toEqual(first);
    expect(first!.length).toBeGreaterThan(150);
  });

  it("leave no entry empty", () => {
    for (const locale of LOCALES) {
      const walk = (tree: Tree, path: string) => {
        for (const [key, value] of Object.entries(tree)) {
          if (typeof value === "string") expect(value.trim(), `${locale}.${path}${key}`).not.toBe("");
          else if (typeof value === "object") walk(value as Tree, `${path}${key}.`);
        }
      };
      walk(MESSAGES[locale] as unknown as Tree, "");
    }
  });

  it("speak Spanish by default, with the labels the interface was specified with", () => {
    expect(DEFAULT_LOCALE).toBe("es");
    const t = MESSAGES.es;
    expect([t.nav.wallet, t.nav.merchant, t.nav.security]).toEqual([
      "Mi wallet",
      "Comercio",
      "Seguridad",
    ]);
    expect(t.header.connect).toBe("Conectar wallet");
    // In Spanish all the way: the pill of the network and the account's state.
    expect(t.header.network.live).toBe("Preprod · En vivo");
    expect(t.account.active).toBe("Activa");
    expect(MESSAGES.en.header.network.live).toBe("Preprod · Live");
    expect(MESSAGES.en.account.active).toBe("Active");
    expect(t.noAccount.create).toBe("Crear cuenta");
    expect(t.balance.deposit).toBe("Depositar");
    expect(t.balance.pay).toBe("Pagar a alguien");
    expect(t.permissions.revoke).toBe("Revocar");
    expect(t.permissions.pending.apply).toBe("Aplicar");
    expect(t.permissions.pending.appliesIn("00:42")).toBe("Se aplica en 00:42");
    expect(t.plans.subscribe).toBe("Suscribirme");
    expect(t.merchant.permission.charge("20 tUSDM")).toBe("Cobrar 20 tUSDM");
    expect(t.merchant.permission.chargeableNow.toLowerCase()).toBe("cobrable ahora");
    expect(t.merchant.permission.nextIn("03:12").toLowerCase()).toBe("próximo en 03:12");
    expect(t.security.cheat.title).toBe("Intentá hacer trampa");
    expect(t.revoke.revoked).toBe("Revocado. El comercio ya no puede cobrar.");
    expect(t.errors.signDeclined).toBe("Cancelaste la firma");
    expect(t.tx.gate.wrongNetwork).toBe("Cambiá tu wallet a Preprod");
    expect(t.tx.phase.confirming).toBe("Confirmando…");
    expect(t.chart.lost).toBe(
      "Los períodos sin cobrar se pierden: el comercio no puede cobrarlos después.",
    );
  });

  it("write a length of time in each language", () => {
    const fiveMinutes = [{ count: 5, unit: "minute" }] as const;
    expect(MESSAGES.es.format.every(fiveMinutes)).toBe("cada 5 min");
    expect(MESSAGES.en.format.every(fiveMinutes)).toBe("every 5 min");
    expect(MESSAGES.es.format.duration([{ count: 1, unit: "day" }])).toBe("1 día");
    expect(MESSAGES.es.format.duration([{ count: 2, unit: "week" }])).toBe("2 semanas");
    expect(MESSAGES.en.format.ago([{ count: 12, unit: "second" }])).toBe("12 s ago");
  });
});
