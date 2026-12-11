/// <reference types="vite/client" />

// The variables of `.env` this app reads (see `.env.example`). Vite inlines
// them at build time: they are configuration, not secrets worth protecting.
interface ImportMetaEnv {
  /** How the app reads the chain: "demeter" (the default) or "blockfrost". */
  readonly VITE_PROVIDER?: string;
  /** The key of that provider. */
  readonly VITE_PROVIDER_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
