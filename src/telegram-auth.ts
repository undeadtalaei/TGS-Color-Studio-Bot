import type { TelegramUser, VerifiedInitData } from "./types.js";

const encoder = new TextEncoder();

function utf8(text: string): Uint8Array<ArrayBuffer> {
  const raw = encoder.encode(text);
  const out = new Uint8Array(raw.byteLength);
  out.set(raw);
  return out;
}

function toHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256(keyBytes: BufferSource, data: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", key, utf8(data));
}

export function extractInitDataFromHeader(authHeader: string | undefined | null): string {
  if (!authHeader) return "";
  const trimmed = authHeader.trim();
  if (/^tma\s+/i.test(trimmed)) return trimmed.replace(/^tma\s+/i, "").trim();
  if (/^bearer\s+/i.test(trimmed)) return trimmed.replace(/^bearer\s+/i, "").trim();
  return trimmed;
}

export async function verifyTelegramInitData(
  initDataRaw: string,
  botToken: string,
  options?: { maxAgeSec?: number; nowSec?: number }
): Promise<VerifiedInitData | null> {
  if (!initDataRaw || !botToken) return null;

  const params = new URLSearchParams(initDataRaw);
  const providedHash = params.get("hash");
  if (!providedHash || !/^[a-f0-9]{64}$/i.test(providedHash)) return null;

  const entries: Array<[string, string]> = [];
  params.forEach((value, key) => {
    if (key !== "hash") entries.push([key, value]);
  });
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join("\n");

  const secretKey = await hmacSha256(utf8("WebAppData"), botToken);
  const expectedBuf = await hmacSha256(secretKey, dataCheckString);
  const expectedHex = toHex(expectedBuf);

  if (!timingSafeEqualHex(expectedHex.toLowerCase(), providedHash.toLowerCase())) {
    return null;
  }

  const authDate = Number(params.get("auth_date") || "0");
  if (!Number.isFinite(authDate) || authDate <= 0) return null;

  const maxAgeSec = options?.maxAgeSec ?? 3600;
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  if (maxAgeSec > 0 && nowSec - authDate > maxAgeSec) {
    return null;
  }
  if (authDate - nowSec > 300) {
    return null;
  }

  const userRaw = params.get("user");
  if (!userRaw) return null;

  let user: TelegramUser;
  try {
    user = JSON.parse(userRaw) as TelegramUser;
  } catch {
    return null;
  }
  if (!user || typeof user.id !== "number" || !Number.isFinite(user.id)) {
    return null;
  }

  return {
    user,
    authDate,
    queryId: params.get("query_id") || undefined,
    startParam: params.get("start_param") || undefined,
    raw: initDataRaw,
  };
}

export async function signInitDataForTest(
  fields: Record<string, string>,
  botToken: string
): Promise<string> {
  const entries = Object.entries(fields)
    .filter(([k]) => k !== "hash")
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join("\n");
  const secretKey = await hmacSha256(utf8("WebAppData"), botToken);
  const hash = toHex(await hmacSha256(secretKey, dataCheckString));
  const params = new URLSearchParams(fields);
  params.set("hash", hash);
  return params.toString();
}
