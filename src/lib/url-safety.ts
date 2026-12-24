const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "mc_cid",
  "mc_eid",
  "msclkid",
  "ref_src",
  "trk",
  "ref",
]);

const PRIVATE_HOSTNAME_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^\[::1\]$/,
  /^fc[0-9a-f]{2}:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
];

export interface SafeUrlResult {
  valid: boolean;
  error?: string;
  canonicalUrl?: string;
  origin?: string;
  hostname?: string;
  pathname?: string;
}

/**
 * Validates and canonicalizes an external HTTP/HTTPS URL while blocking
 * private/loopback network targets (SSRF guard) and stripping tracking params.
 */
export function normalizeExternalUrl(rawInput: string): SafeUrlResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: "URL không được để trống" };
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { valid: false, error: "Định dạng URL không hợp lệ" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, error: "Chỉ hỗ trợ giao thức HTTP/HTTPS" };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: "Không chấp nhận URL chứa thông tin xác thực" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname || !hostname.includes(".")) {
    return { valid: false, error: "Tên miền công khai không hợp lệ" };
  }

  if (PRIVATE_HOSTNAME_PATTERNS.some((pattern) => pattern.test(hostname))) {
    return { valid: false, error: "Tên miền nội bộ/loopback bị chặn để an toàn SSRF" };
  }

  const keptParams = new URLSearchParams();
  for (const [key, value] of parsed.searchParams.entries()) {
    const lowerKey = key.toLowerCase();
    if (lowerKey.startsWith("utm_") || TRACKING_PARAMS.has(lowerKey)) {
      continue;
    }
    keptParams.append(key, value);
  }

  const cleanHostname = hostname.replace(/^www\./, "");
  const portPart =
    parsed.port &&
    !(parsed.protocol === "http:" && parsed.port === "80") &&
    !(parsed.protocol === "https:" && parsed.port === "443")
      ? `:${parsed.port}`
      : "";

  const origin = `${parsed.protocol}//${hostname}${portPart}`;
  const canonicalOrigin = `${parsed.protocol}//${cleanHostname}${portPart}`;
  const pathname = parsed.pathname || "/";
  const query = keptParams.toString();

  return {
    valid: true,
    canonicalUrl: `${canonicalOrigin}${pathname}${query ? `?${query}` : ""}`,
    origin,
    hostname: cleanHostname,
    pathname,
  };
}

/**
 * Generates a deterministic SHA-256 hex digest using Web Crypto (works in Node & Edge).
 */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Builds a clean ASCII slug suitable for URL paths and DB unique slugs.
 */
export function slugifyText(input: string, maxLength = 64): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength);
}

const ATS_BOARD_URL_BUILDERS: Record<string, (slug: string) => string> = {
  lever: (slug) => `https://jobs.lever.co/${slug}`,
  greenhouse: (slug) => `https://boards.greenhouse.io/${slug}`,
  ashby: (slug) => `https://jobs.ashbyhq.com/${slug}`,
  workable: (slug) => `https://apply.workable.com/${slug}`,
  smartrecruiters: (slug) => `https://jobs.smartrecruiters.com/${slug}`,
  recruitee: (slug) => `https://${slug}.recruitee.com`,
  breezy: (slug) => `https://${slug}.breezy.hr`,
  teamtailor: (slug) => `https://${slug}.teamtailor.com`,
};

/**
 * Reconstructs the public ATS career board URL from an ATS provider and slug.
 */
export function resolveAtsBoardUrl(
  provider: string | null | undefined,
  slug: string | null | undefined
): string | null {
  const normalizedProvider = provider?.trim().toLowerCase();
  const normalizedSlug = slug?.trim();
  if (!normalizedProvider || !normalizedSlug) return null;
  const builder = ATS_BOARD_URL_BUILDERS[normalizedProvider];
  return builder ? builder(normalizedSlug) : null;
}
