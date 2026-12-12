// Minimal browser shim for Node's `crypto` built-in, backed by Web Crypto.
// Replaces the full `crypto-browserify` + `elliptic` polyfill in Vite builds.

export function randomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  globalThis.crypto.getRandomValues(bytes);
  return typeof Buffer !== "undefined" ? Buffer.from(bytes) : bytes;
}

export function getRandomValues<T extends ArrayBufferView<ArrayBuffer>>(array: T): T {
  return globalThis.crypto.getRandomValues(array);
}

export function pbkdf2Sync(): never {
  throw new Error("pbkdf2Sync is not available in the browser");
}

export default {
  randomBytes,
  getRandomValues,
  pbkdf2Sync,
};
