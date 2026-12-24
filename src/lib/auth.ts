import { NextResponse, type NextRequest } from "next/server";

export const SESSION_COOKIE_NAME = "jcc_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AccessState {
  authEnabled: boolean;
  publicReadOnly: boolean;
  authenticated: boolean;
  canMutate: boolean;
}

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

export function isPublicReadOnlyMode(): boolean {
  const raw = process.env.PUBLIC_READ_ONLY?.trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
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
 * Verifies a stateless HMAC session cookie strictly against ADMIN_PASSWORD.
 * Returns false whenever ADMIN_PASSWORD is unset, failing closed for admin writes.
 */
export async function isAuthenticatedAdmin(token: string | undefined): Promise<boolean> {
  if (!isAuthProtectionEnabled() || !token) {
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

/**
 * Resolves the effective access state for the current request across private mode,
 * public read-only showcase mode (PUBLIC_READ_ONLY=true), and local dev mode.
 */
export async function getRequestAccessState(token: string | undefined): Promise<AccessState> {
  const authEnabled = isAuthProtectionEnabled();
  const publicReadOnly = isPublicReadOnlyMode();
  const authenticated = await isAuthenticatedAdmin(token);
  const canMutate = authEnabled ? authenticated : !publicReadOnly;
  return { authEnabled, publicReadOnly, authenticated, canMutate };
}

/**
 * Enforces admin (or optional n8n CRON_SECRET) permission inside API route handlers
 * as defense-in-depth alongside src/proxy.ts. Returns a 401 response if denied.
 */
export async function authorizeMutationRequest(
  request: NextRequest,
  options: { allowCron?: boolean } = {}
): Promise<NextResponse | null> {
  if (
    options.allowCron &&
    isValidCronRequest(
      request.headers.get("authorization"),
      request.headers.get("x-cron-secret")
    )
  ) {
    return null;
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const access = await getRequestAccessState(token);
  if (access.canMutate) {
    return null;
  }

  return NextResponse.json(
    {
      ok: false,
      readOnly: access.publicReadOnly,
      error: access.publicReadOnly
        ? "Chế độ chỉ xem công khai — hãy đăng nhập Quản trị để thực hiện thao tác này"
        : "Chưa đăng nhập hoặc phiên làm việc hết hạn",
    },
    { status: 401 }
  );
}

/**
 * Backward-compatible session verification helper; respects local dev mode only when
 * PUBLIC_READ_ONLY is not enabled.
 */
export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  const access = await getRequestAccessState(token);
  return access.canMutate;
}
