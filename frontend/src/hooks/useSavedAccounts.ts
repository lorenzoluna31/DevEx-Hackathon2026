import { useSyncExternalStore } from "react";

import { accountsStore, type SavedAccounts } from "@/lib/accounts";

/** The accounts this browser knows, and which one each view shows. */
export function useSavedAccounts(): SavedAccounts {
  return useSyncExternalStore(accountsStore.subscribe, accountsStore.get);
}
