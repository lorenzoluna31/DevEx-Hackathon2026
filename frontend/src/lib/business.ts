import { useSyncExternalStore } from "react";

import { planOfMerchant, PLANS } from "@/config/plans";
import { TUSDM } from "@/config/network";

import { cleanPlanName, planProblem, type SharedPlan } from "./planLink";

// What a browser remembers of commerce, with no server: the plans its
// merchants created, the customers they were told about, and the names of the
// merchants its subscriber signed up with. All of it is public chain data or
// what someone chose to share. It is kept in localStorage; losing it loses no
// money: the subscriptions and charges are on chain.

/** A plan a merchant created in this browser. */
export type StoredPlan = SharedPlan & {
  id: string;
  createdAt: number;
  /** A plan of the demo (`config/plans.ts`): shown, never removed. */
  demo?: boolean;
};

type BusinessState = {
  plans: readonly StoredPlan[];
  /** The account addresses of the customers this browser was told about. */
  customers: readonly string[];
  /** What subscribers here call each merchant, by its key hash. */
  names: Readonly<Record<string, string>>;
};

const STORAGE_KEY = "onesign.business.v1";
const EMPTY: BusinessState = { plans: [], customers: [], names: {} };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readPlan(value: unknown): StoredPlan | null {
  if (!isRecord(value)) return null;
  const { id, createdAt, name, amount, unit, periodMs, merchantKeyHash, payee } = value;
  if (typeof id !== "string" || typeof createdAt !== "number") return null;
  if (typeof name !== "string" || typeof amount !== "string" || !/^[0-9]{1,25}$/.test(amount)) return null;
  if (typeof unit !== "string" || typeof periodMs !== "number") return null;
  if (typeof merchantKeyHash !== "string" || typeof payee !== "string") return null;
  const plan: StoredPlan = {
    id,
    createdAt,
    name,
    amount: BigInt(amount),
    unit,
    periodMs,
    merchantKeyHash,
    payee,
  };
  return planProblem(plan) === null ? plan : null;
}

/** What storage holds, each entry checked again: a stored plan is not trusted. */
export function parseBusiness(text: string | null): BusinessState {
  if (text === null) return EMPTY;
  try {
    const json: unknown = JSON.parse(text);
    if (!isRecord(json)) return EMPTY;
    const plans = Array.isArray(json.plans)
      ? json.plans.map(readPlan).filter((plan): plan is StoredPlan => plan !== null)
      : [];
    const customers = Array.isArray(json.customers)
      ? json.customers.filter((a): a is string => typeof a === "string" && /^addr(_test)?1[0-9a-z]+$/.test(a))
      : [];
    const names: Record<string, string> = {};
    if (isRecord(json.names)) {
      for (const [key, name] of Object.entries(json.names)) {
        if (/^[0-9a-f]{56}$/.test(key) && typeof name === "string") {
          const clean = cleanPlanName(name).slice(0, 40);
          if (clean.length > 0) names[key] = clean;
        }
      }
    }
    return { plans, customers: [...new Set(customers)], names };
  } catch {
    return EMPTY;
  }
}

function serialize(state: BusinessState): string {
  return JSON.stringify({
    plans: state.plans.map((plan) => ({ ...plan, amount: plan.amount.toString() })),
    customers: state.customers,
    names: state.names,
  });
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

let state: BusinessState = parseBusiness(storage()?.getItem(STORAGE_KEY) ?? null);
const listeners = new Set<() => void>();

function set(next: BusinessState): void {
  state = next;
  try {
    storage()?.setItem(STORAGE_KEY, serialize(next));
  } catch {
    // A storage that refuses: it lasts as long as the page.
  }
  for (const listener of listeners) listener();
}

function newId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const business = {
  get: (): BusinessState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        state = parseBusiness(event.newValue);
        listener();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },
  /** Keep a new plan; returns it, or null when it is not a valid plan. */
  addPlan(plan: SharedPlan, now: number = Date.now()): StoredPlan | null {
    if (planProblem(plan) !== null) return null;
    const stored: StoredPlan = { ...plan, id: newId(), createdAt: now };
    set({ ...state, plans: [stored, ...state.plans] });
    return stored;
  },
  removePlan(id: string): void {
    set({ ...state, plans: state.plans.filter((plan) => plan.id !== id) });
  },
  addCustomer(address: string): void {
    if (state.customers.includes(address)) return;
    set({ ...state, customers: [address, ...state.customers] });
  },
  removeCustomer(address: string): void {
    set({ ...state, customers: state.customers.filter((a) => a !== address) });
  },
  /** Remember what a subscriber here calls a merchant. */
  name(keyHash: string, name: string): void {
    const clean = cleanPlanName(name).slice(0, 40);
    if (clean.length === 0 || state.names[keyHash] === clean) return;
    set({ ...state, names: { ...state.names, [keyHash]: clean } });
  },
};

export function useBusiness(): BusinessState {
  return useSyncExternalStore(business.subscribe, business.get, business.get);
}

/** The demo's plans, as stored plans. */
export const DEMO_PLANS: readonly StoredPlan[] = PLANS.map((plan) => ({
  id: plan.id,
  createdAt: 0,
  name: plan.name,
  amount: plan.amount,
  unit: TUSDM.unit,
  periodMs: plan.periodMs,
  merchantKeyHash: plan.merchantKeyHash,
  payee: plan.payee,
  demo: true,
}));

/** The plans of the merchant whose keys are `keyHashes`: its own, and the demo's when it is B or C. */
export function plansOf(all: readonly StoredPlan[], keyHashes: readonly string[]): StoredPlan[] {
  return [...all, ...DEMO_PLANS].filter((plan) => keyHashes.includes(plan.merchantKeyHash));
}

/** What the app calls a merchant: the demo's name, a name a link gave, or null. */
export function merchantName(keyHash: string, current: BusinessState = state): string | null {
  return (
    planOfMerchant(keyHash)?.name ??
    current.names[keyHash] ??
    current.plans.find((plan) => plan.merchantKeyHash === keyHash)?.name ??
    null
  );
}
