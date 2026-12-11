export const SESSION_COOKIE_NAME = "jcc_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    "local-dev-insecure-fallback-secret"
  );
}

export function isAuthProtectionEnabled(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim());
}

/**
 * Validates machine-to-machine scheduled calls (e.g. n8n Cron) using CRON_SECRET
 * via either `x-cron-secret` header or `Authorization: Bearer <secret>`.
 */
export function isValidCronRequest(
  authHeader: string | null,
  xCronSecret: string | null
): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const bearer = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const candidate = xCronSecret?.trim() || bearer;
  return Boolean(candidate) && timingSafeStringEqual(candidate, secret);
}

/**
 * Constant-time string equality check to prevent timing attacks on secret comparisons.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (bufA[i] ?? 0) ^ (bufB[i] ?? 0);
  }
  return diff === 0;
}

async function signPayload(payloadB64: string): Promise<string> {
  const keyData = new TextEncoder().encode(getAuthSecret());
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(payloadB64)
  );
  return btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeBase64Url(b64Url: string): string {
  const padded = b64Url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Creates a stateless HMAC-SHA256 signed session cookie valid for 7 days.
 */
export async function createSessionToken(): Promise<string> {
  const payload = JSON.stringify({
    role: "admin",
    exp: Date.now() + SESSION_TTL_MS,
  });
  const payloadB64 = encodeBase64Url(payload);
  const sig = await signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

/**
 * Verifies the stateless HMAC session cookie (works in Next middleware & Node routes).
 */
export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  if (!isAuthProtectionEnabled()) {
    return true;
  }
  if (!token) {
    return false;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return false;
  }

  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) {
    return false;
  }

  try {
    const expectedSig = await signPayload(payloadB64);
    if (!timingSafeStringEqual(providedSig, expectedSig)) {
      return false;
    }

    const decoded = JSON.parse(decodeBase64Url(payloadB64)) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === "admin" && typeof decoded.exp === "number" && decoded.exp > Date.now();
  } catch {
    return false;
  }
}
