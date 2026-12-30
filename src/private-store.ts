/**
 * Group settings live in a public repository, so they are stored AES-GCM encrypted
 * with a key derived from the bot token. Changing the token makes old data unreadable.
 */
const toB64 = (bytes: Uint8Array): string => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
const fromB64 = (b64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function deriveKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tgs-group-store:${secret}`));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export function isSealed(value: unknown): value is { enc: "v1"; iv: string; data: string } {
  return Boolean(value && typeof value === "object" && (value as { enc?: unknown }).enc === "v1");
}

export async function sealJson(value: unknown, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await deriveKey(secret), plain);
  return JSON.stringify({ enc: "v1", iv: toB64(iv), data: toB64(new Uint8Array(cipher)) }) + "\n";
}

/** Returns legacy plaintext values unchanged; throws when a sealed value cannot be opened. */
export async function openJson(value: unknown, secret: string): Promise<unknown> {
  if (!isSealed(value)) return value;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(value.iv) },
    await deriveKey(secret),
    fromB64(value.data)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
