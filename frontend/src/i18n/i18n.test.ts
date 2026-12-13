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
    expect([t.nav.home, t.nav.subscriptions, t.nav.activity, t.nav.business]).toEqual([
      "Inicio",
      "Suscripciones",
      "Actividad",
      "Mi negocio",
    ]);
    expect(t.welcome.title).toBe("Suscripciones que nunca te cobran de más.");
    expect(t.welcome.subtitle).toBe("Cancelás cuando quieras.");
    expect(t.home.balanceLabel).toBe("Saldo disponible");
    expect(t.home.topUp).toBe("Cargar saldo");
    expect(t.home.send).toBe("Enviar");
    expect(t.home.emptyCard).toBe("Sumá tu primera suscripción");
    expect(t.subscriptions.cancel).toBe("Cancelar suscripción");
    expect(t.subscribe.button).toBe("Suscribirme");
    expect(t.subscribe.never).toBe("Nunca te va a cobrar más que esto.");
    expect(t.business.customers.charge("$20,00")).toBe("Cobrar ahora · $20,00");
    expect(t.business.customers.notInPlan).toBe("Este cliente no está en ninguno de tus planes.");
    expect(t.testnet.banner).toBe("Red de prueba: el dinero no es real.");
    expect(t.testnet.faucet).toBe("Conseguir saldo de prueba");
    expect(t.wallet.wrongNetwork).toBe("Tu wallet está en otra red. Cambiala a Preprod.");
    expect(t.send.isAccount).toBe(
      "Esa es una cuenta OneSign. Para cargarle saldo, el dueño usa Cargar saldo.",
    );
    expect(t.account.backupHint).toBe(
      "Guardá esta copia: sin ella no podés manejar tu cuenta desde otro navegador.",
    );
    expect(t.onboarding.confirmOf(1, 3)).toBe("Confirmación 1 de 3");
    expect(t.format.per.month).toBe("por mes");
    expect(MESSAGES.en.home.topUp).toBe("Add money");
    expect(MESSAGES.en.welcome.title).toBe("Subscriptions that never overcharge you.");
  });

  it("write a length of time in each language", () => {
    const fiveMinutes = [{ count: 5, unit: "minute" }] as const;
    expect(MESSAGES.es.format.every(fiveMinutes)).toBe("cada 5 minutos");
    expect(MESSAGES.en.format.every(fiveMinutes)).toBe("every 5 minutes");
    expect(MESSAGES.es.format.duration([{ count: 1, unit: "day" }])).toBe("1 día");
    expect(MESSAGES.es.format.duration([{ count: 2, unit: "week" }])).toBe("2 semanas");
    expect(MESSAGES.en.format.ago([{ count: 12, unit: "second" }])).toBe("12 seconds ago");
  });
});
