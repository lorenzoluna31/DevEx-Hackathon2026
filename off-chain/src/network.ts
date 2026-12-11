// The public networks this project runs on, and where each is read from.
//
// This module is pure and has no Node-only dependencies: the development CLI
// and a browser frontend both import it, so there is one place that knows the
// address of the provider.

/** The network id of each public network: 1 for mainnet, 0 for the test ones. */
export const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

/** Demeter's Blockfrost-compatible API, authenticated by the key in the hostname. */
export const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;
