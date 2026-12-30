import { fromBase64Bytes, toBase64Bytes } from "./store-utils.js";

/**
 * Group settings live in a public repository, so they are stored AES-GCM encrypted
 * with a key derived from the bot token. Changing the token makes old data unreadable.
 */
const keyCache = new Map<string, Promise<CryptoKey>>();
const KEY_CACHE_MAX = 16;

function deriveKey(secret: string): Promise<CryptoKey> {
  const cached = keyCache.get(secret);
  if (cached) return cached;
  if (keyCache.size >= KEY_CACHE_MAX) {
    const oldest = keyCache.keys().next().value;
    if (oldest !== undefined) keyCache.delete(oldest);
  }
  const promise = (async () => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tgs-group-store:${secret}`));
    return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
  })();
  promise.catch(() => {
    if (keyCache.get(secret) === promise) keyCache.delete(secret);
  });
  keyCache.set(secret, promise);
  return promise;
}

export function isSealed(value: unknown): value is { enc: "v1"; iv: string; data: string } {
  return Boolean(value && typeof value === "object" && (value as { enc?: unknown }).enc === "v1");
}

export async function sealJson(value: unknown, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await deriveKey(secret), plain);
  return JSON.stringify({ enc: "v1", iv: toBase64Bytes(iv), data: toBase64Bytes(new Uint8Array(cipher)) }) + "\n";
}

/** Returns legacy plaintext values unchanged; throws when a sealed value cannot be opened. */
export async function openJson(value: unknown, secret: string): Promise<unknown> {
  if (!isSealed(value)) return value;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Bytes(value.iv) },
    await deriveKey(secret),
    fromBase64Bytes(value.data)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
