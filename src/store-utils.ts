/** Shared encoding and timeout utilities for remote GitHub stores and API calls. */

export const GITHUB_STORE_TIMEOUT_MS = 12_000;

export function toBase64Bytes(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    chunks.push(String.fromCharCode(...sub));
  }
  return btoa(chunks.join(""));
}

export function fromBase64Bytes(b64: string): Uint8Array<ArrayBuffer> {
  const clean = String(b64 || "").replace(/\s+/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function toBase64Utf8(str: string): string {
  return toBase64Bytes(new TextEncoder().encode(str));
}

export function fromBase64Utf8(b64: string): string {
  return new TextDecoder().decode(fromBase64Bytes(b64));
}

export function withTimeoutSignal(timeoutMs: number): AbortSignal | undefined {
  if (timeoutMs <= 0 || typeof AbortSignal === "undefined" || typeof AbortSignal.timeout !== "function") {
    return undefined;
  }
  return AbortSignal.timeout(timeoutMs);
}
