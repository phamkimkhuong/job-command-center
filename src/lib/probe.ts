import * as cheerio from "cheerio";
import { classifyJobRelevance, buildDedupeKey } from "./job-filters";
import type { ProbeJobPreview, ProbeResult, RecruitmentChannel } from "./types";
import { normalizeExternalUrl, sha256Hex, slugifyText } from "./url-safety";

const BOT_USER_AGENT =
  "Mozilla/5.0 (compatible; ITJobCommandCenter/1.0; +https://github.com/job-command-center)";
const MAX_HTML_BYTES = 2_500_000;
const MAX_JSON_BYTES = 20_000_000;
const HTTP_TIMEOUT_MS = 12_000;

function parseJsonSafe<T>(
  text: string,
  providerLabel: string
): { ok: true; data: T } | { ok: false; error: string } {
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON";
    return {
      ok: false,
      error: `Không parse được JSON từ ${providerLabel}: ${msg}`,
    };
  }
}

interface RobotsRules {
  found: boolean;
  crawlDelaySeconds: number;
  disallowPrefixes: string[];
  allowPrefixes: string[];
  sitemaps: string[];
}

interface RawCandidateJob {
  external_job_id: string | null;
  title: string;
  job_url: string;
  apply_url: string | null;
  location_raw: string | null;
  work_mode_hint: string | null;
  employment_type: string | null;
  salary_raw: string | null;
  posted_at: string | null;
  description_text: string | null;
}

const SLEEP = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const CHALLENGE_INTERSTITIAL_PATTERNS = [
  /just a moment\.\.\./i,
  /checking your browser before accessing/i,
  /window\._cf_chl_opt|cf_chl_opt/i,
  /<title[^>]*>\s*(?:just a moment|attention required|verify you are human|access denied|ddos-guard)[^<]*<\/title>/i,
  /px-captcha/i,
];

const WIDGET_ANTIBOT_PATTERNS = [
  /cf-turnstile/i,
  /challenges\.cloudflare\.com/i,
  /verify you are human/i,
];

function detectAntiBotHtml(status: number, body: string): string | null {
  const hasInterstitial = CHALLENGE_INTERSTITIAL_PATTERNS.some((p) => p.test(body));
  const hasWidgetMarker = WIDGET_ANTIBOT_PATTERNS.some((p) => p.test(body));

  if ((status === 403 || status === 429 || status === 503) && (hasInterstitial || hasWidgetMarker)) {
    return `Website yêu cầu xác minh chống bot / Cloudflare Challenge (HTTP ${status}) — dừng quét để tuân thủ an toàn.`;
  }

  if (hasInterstitial) {
    return "Website được bảo vệ bởi Cloudflare Turnstile / CAPTCHA — dừng quét tự động.";
  }

  // Only treat Turnstile/CAPTCHA script tags on HTTP 200 as a blocking gate when the page itself
  // looks like a short challenge interstitial; public recruitment pages often embed Turnstile only
  // inside a candidate contact/application form while exposing open job listings.
  if (hasWidgetMarker && stripHtmlToText(body).length < 700) {
    return "Website được bảo vệ bởi Cloudflare Turnstile / CAPTCHA — dừng quét tự động.";
  }

  return null;
}

async function fetchTextSafe(
  url: string,
  accept = "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8"
): Promise<{
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  text: string;
  blockedReason?: string;
  error?: string;
}> {
  const safeCheck = normalizeExternalUrl(url);
  if (!safeCheck.valid || !safeCheck.canonicalUrl) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      contentType: "",
      text: "",
      error: safeCheck.error || "URL không an toàn",
    };
  }

  try {
    const response = await fetch(safeCheck.canonicalUrl, {
      method: "GET",
      headers: {
        "User-Agent": BOT_USER_AGENT,
        Accept: accept,
      },
      redirect: "follow",
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });

    // Guard against redirect targets resolving to private/loopback addresses
    const finalCheck = normalizeExternalUrl(response.url || safeCheck.canonicalUrl);
    if (!finalCheck.valid) {
      return {
        ok: false,
        status: response.status,
        finalUrl: response.url,
        contentType: "",
        text: "",
        error: finalCheck.error || "Redirect target blocked by SSRF guard",
      };
    }

    const contentType = response.headers.get("content-type") || "";
    const isJsonResponse =
      accept.includes("application/json") || contentType.includes("application/json");
    const maxBytes = isJsonResponse ? MAX_JSON_BYTES : MAX_HTML_BYTES;
    const rawBody = await response.text();
    if (isJsonResponse && rawBody.length > maxBytes) {
      return {
        ok: false,
        status: response.status,
        finalUrl: response.url || safeCheck.canonicalUrl,
        contentType,
        text: "",
        error: `Payload JSON từ ATS vượt quá giới hạn ${(maxBytes / 1_000_000).toFixed(0)}MB (${rawBody.length} bytes)`,
      };
    }
    const text = rawBody.slice(0, maxBytes);
    const blockedReason = detectAntiBotHtml(response.status, text);

    if (blockedReason) {
      return {
        ok: false,
        status: response.status,
        finalUrl: response.url,
        contentType,
        text: "",
        blockedReason,
        error: blockedReason,
      };
    }

    return {
      ok: response.ok,
      status: response.status,
      finalUrl: response.url || safeCheck.canonicalUrl,
      contentType,
      text,
      error: response.ok ? undefined : `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      finalUrl: safeCheck.canonicalUrl,
      contentType: "",
      text: "",
      error: error instanceof Error ? error.message : "Lỗi mạng / timeout",
    };
  }
}

export function stripHtmlToText(htmlOrText: string | null | undefined): string {
  if (!htmlOrText) return "";
  if (!htmlOrText.includes("<")) {
    return htmlOrText.replace(/\s+/g, " ").trim();
  }
  const $ = cheerio.load(htmlOrText);
  $("script, style, noscript, svg").remove();
  return $.text().replace(/\s+/g, " ").trim();
}

function titleFromSlug(urlPath: string): string {
  const segments = urlPath.split("/").filter(Boolean);
  const last = decodeURIComponent(segments[segments.length - 1] || "");
  if (!last) return "Vị trí tuyển dụng";
  return last
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Parses User-agent: * directives and Sitemap URLs from robots.txt.
 */
async function fetchRobotsTxt(origin: string): Promise<RobotsRules> {
  const res = await fetchTextSafe(`${origin}/robots.txt`, "text/plain,*/*");
  const rules: RobotsRules = {
    found: res.ok && res.status === 200,
    crawlDelaySeconds: 2,
    disallowPrefixes: [],
    allowPrefixes: [],
    sitemaps: [],
  };

  if (!rules.found || !res.text) {
    return rules;
  }

  let inWildcardSection = false;
  for (const rawLine of res.text.split(/\r?\n/)) {
    const line = rawLine.split("#")[0]?.trim() || "";
    if (!line) continue;

    const lower = line.toLowerCase();
    if (lower.startsWith("sitemap:")) {
      const sitemapUrl = line.slice(8).trim();
      if (sitemapUrl) rules.sitemaps.push(sitemapUrl);
      continue;
    }

    if (lower.startsWith("user-agent:")) {
      const agent = line.slice(11).trim();
      inWildcardSection = agent === "*";
      continue;
    }

    if (!inWildcardSection) continue;

    if (lower.startsWith("crawl-delay:")) {
      const parsed = Number.parseFloat(line.slice(12).trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        rules.crawlDelaySeconds = Math.min(Math.max(Math.ceil(parsed), 1), 10);
      }
    } else if (lower.startsWith("disallow:")) {
      const prefix = line.slice(9).trim();
      if (prefix) rules.disallowPrefixes.push(prefix);
    } else if (lower.startsWith("allow:")) {
      const prefix = line.slice(6).trim();
      if (prefix) rules.allowPrefixes.push(prefix);
    }
  }

  return rules;
}

function isAllowedByRobots(pathname: string, rules: RobotsRules): boolean {
  if (!rules.found) return true;
  if (rules.disallowPrefixes.includes("/")) return false;

  let longestDisallow = 0;
  for (const dis of rules.disallowPrefixes) {
    if (dis && pathname.startsWith(dis) && dis.length > longestDisallow) {
      longestDisallow = dis.length;
    }
  }
  if (longestDisallow === 0) return true;

  let longestAllow = 0;
  for (const allow of rules.allowPrefixes) {
    if (allow && pathname.startsWith(allow) && allow.length > longestAllow) {
      longestAllow = allow.length;
    }
  }
  return longestAllow > longestDisallow;
}

export interface DetectedAtsTarget {
  atsProvider: string | null;
  atsAccountSlug: string | null;
  companyNameHint: string | null;
  platformCode: string;
}

export function detectAtsFromUrl(urlStr: string): DetectedAtsTarget {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return {
      atsProvider: null,
      atsAccountSlug: null,
      companyNameHint: null,
      platformCode: "company_web",
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const segments = parsed.pathname.split("/").filter(Boolean);

  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    const slug = segments[0] || null;
    if (slug) {
      return {
        atsProvider: "lever",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "lever",
      };
    }
  }

  if (
    host === "boards.greenhouse.io" ||
    host === "job-boards.greenhouse.io" ||
    host === "boards.eu.greenhouse.io" ||
    host === "job-boards.eu.greenhouse.io"
  ) {
    const slug = segments[0] || null;
    if (slug) {
      return {
        atsProvider: "greenhouse",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "greenhouse",
      };
    }
  }

  if (host === "jobs.ashbyhq.com") {
    const slug = segments[0] || null;
    if (slug) {
      return {
        atsProvider: "ashby",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "ashby",
      };
    }
  }

  if (host === "apply.workable.com") {
    const slug = segments[0] || null;
    if (slug) {
      return {
        atsProvider: "workable",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "workable",
      };
    }
  }

  if (host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") {
    const slug = segments[0] || null;
    if (slug) {
      return {
        atsProvider: "smartrecruiters",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "smartrecruiters",
      };
    }
  }

  if (host.endsWith(".recruitee.com")) {
    const slug = host.replace(/\.recruitee\.com$/, "");
    if (slug && slug !== "www") {
      return {
        atsProvider: "recruitee",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "recruitee",
      };
    }
  }

  if (host.endsWith(".myworkdayjobs.com")) {
    const slug = host.split(".")[0] || null;
    return {
      atsProvider: "workday",
      atsAccountSlug: slug,
      companyNameHint: slug ? titleFromSlug(slug) : null,
      platformCode: "workday",
    };
  }

  if (
    host === "apply.manatal.com" ||
    host === "careers.manatal.com" ||
    host === "careers-page.com" ||
    host.endsWith(".careers-page.com")
  ) {
    const isPathBased =
      host === "apply.manatal.com" ||
      host === "careers.manatal.com" ||
      host === "careers-page.com";
    const rawSlug = isPathBased
      ? segments[0] || null
      : host.replace(/\.careers-page\.com$/, "");
    const slug =
      rawSlug && !["www", "job", "jobs", "search"].includes(rawSlug.toLowerCase())
        ? rawSlug
        : null;
    return {
      atsProvider: "manatal",
      atsAccountSlug: slug,
      companyNameHint: slug ? titleFromSlug(slug) : null,
      platformCode: "manatal",
    };
  }

  if (host.endsWith(".jobs.personio.de") || host.endsWith(".jobs.personio.com")) {
    const slug = host.split(".")[0] || null;
    return {
      atsProvider: "personio",
      atsAccountSlug: slug,
      companyNameHint: slug ? titleFromSlug(slug) : null,
      platformCode: "personio",
    };
  }

  if (host.endsWith(".breezy.hr") && host !== "breezy.hr") {
    const slug = host.replace(/\.breezy\.hr$/, "");
    if (slug && slug !== "www" && slug !== "app") {
      return {
        atsProvider: "breezy",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "breezy",
      };
    }
  }

  if (host.endsWith(".teamtailor.com") && host !== "teamtailor.com") {
    const slug = host.replace(/\.teamtailor\.com$/, "");
    if (slug && slug !== "www" && slug !== "app") {
      return {
        atsProvider: "teamtailor",
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: "teamtailor",
      };
    }
  }

  if (host === "hiring.base.vn") {
    return {
      atsProvider: "base_vn",
      atsAccountSlug: segments[0] || null,
      companyNameHint: segments[0] ? titleFromSlug(segments[0]) : null,
      platformCode: "base_vn",
    };
  }

  return {
    atsProvider: null,
    atsAccountSlug: null,
    companyNameHint: null,
    platformCode: "company_web",
  };
}

function detectEmbeddedAtsInHtml(html: string): DetectedAtsTarget | null {
  const patterns: Array<{ regex: RegExp; provider: string; platformCode: string }> = [
    {
      regex: /https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)/i,
      provider: "greenhouse",
      platformCode: "greenhouse",
    },
    {
      regex: /https?:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9_-]+)/i,
      provider: "lever",
      platformCode: "lever",
    },
    {
      regex: /https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_-]+)/i,
      provider: "ashby",
      platformCode: "ashby",
    },
    {
      regex: /https?:\/\/apply\.workable\.com\/([a-z0-9_-]+)/i,
      provider: "workable",
      platformCode: "workable",
    },
    {
      regex: /https?:\/\/jobs\.smartrecruiters\.com\/([a-z0-9_-]+)/i,
      provider: "smartrecruiters",
      platformCode: "smartrecruiters",
    },
    {
      regex: /https?:\/\/([a-z0-9_-]+)\.recruitee\.com/i,
      provider: "recruitee",
      platformCode: "recruitee",
    },
    {
      regex: /https?:\/\/([a-z0-9_-]+)\.breezy\.hr/i,
      provider: "breezy",
      platformCode: "breezy",
    },
    {
      regex: /https?:\/\/([a-z0-9_-]+)\.teamtailor\.com/i,
      provider: "teamtailor",
      platformCode: "teamtailor",
    },
  ];

  for (const item of patterns) {
    const match = html.match(item.regex);
    const slug = match?.[1];
    if (slug && !["embed", "js", "api", "assets"].includes(slug.toLowerCase())) {
      return {
        atsProvider: item.provider,
        atsAccountSlug: slug,
        companyNameHint: titleFromSlug(slug),
        platformCode: item.platformCode,
      };
    }
  }
  return null;
}

async function fetchAtsJsonJobs(
  provider: string,
  slug: string,
  sourceUrl: string
): Promise<{ ok: boolean; jobs: RawCandidateJob[]; error?: string }> {
  if (/[\s&]/.test(slug)) {
    return {
      ok: false,
      jobs: [],
      error: `ATS slug không hợp lệ ("${slug}")`,
    };
  }
  const isEu = sourceUrl.includes(".eu.");

  if (provider === "greenhouse") {
    const apiBase = isEu
      ? "https://boards-api.eu.greenhouse.io"
      : "https://boards-api.greenhouse.io";
    const res = await fetchTextSafe(
      `${apiBase}/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
      "application/json"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const parsed = parseJsonSafe<{
      jobs?: Array<{
        id?: number;
        title?: string;
        absolute_url?: string;
        location?: { name?: string };
        content?: string;
        updated_at?: string;
        first_published?: string;
      }>;
    }>(res.text, "Greenhouse");
    if (!parsed.ok) return { ok: false, jobs: [], error: parsed.error };
    const data = parsed.data;

    const jobs: RawCandidateJob[] = (data.jobs || []).map((j) => ({
      external_job_id: j.id ? String(j.id) : null,
      title: j.title || "Untitled",
      job_url: j.absolute_url || `${sourceUrl}`,
      apply_url: j.absolute_url || null,
      location_raw: j.location?.name || null,
      work_mode_hint: null,
      employment_type: null,
      salary_raw: null,
      posted_at: j.first_published || j.updated_at || null,
      description_text: stripHtmlToText(j.content),
    }));
    return { ok: true, jobs };
  }

  if (provider === "lever") {
    const apiBase = isEu ? "https://api.eu.lever.co" : "https://api.lever.co";
    const res = await fetchTextSafe(
      `${apiBase}/v0/postings/${encodeURIComponent(slug)}?mode=json`,
      "application/json"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const parsed = parseJsonSafe<
      Array<{
        id?: string;
        text?: string;
        hostedUrl?: string;
        applyUrl?: string;
        workplaceType?: string;
        createdAt?: number;
        descriptionPlain?: string;
        categories?: { location?: string; commitment?: string };
      }>
    >(res.text, "Lever");
    if (!parsed.ok) return { ok: false, jobs: [], error: parsed.error };
    const data = parsed.data;

    const jobs: RawCandidateJob[] = (Array.isArray(data) ? data : []).map((j) => ({
      external_job_id: j.id || null,
      title: j.text || "Untitled",
      job_url: j.hostedUrl || sourceUrl,
      apply_url: j.applyUrl || j.hostedUrl || null,
      location_raw: j.categories?.location || null,
      work_mode_hint: j.workplaceType || null,
      employment_type: j.categories?.commitment || null,
      salary_raw: null,
      posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      description_text: j.descriptionPlain || "",
    }));
    return { ok: true, jobs };
  }

  if (provider === "ashby") {
    const res = await fetchTextSafe(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`,
      "application/json"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const parsed = parseJsonSafe<{
      jobs?: Array<{
        id?: string;
        title?: string;
        jobUrl?: string;
        applyUrl?: string;
        location?: string;
        isRemote?: boolean;
        employmentType?: string;
        publishedAt?: string;
        descriptionPlain?: string;
        compensation?: { compensationTierSummary?: string };
      }>;
    }>(res.text, "Ashby");
    if (!parsed.ok) return { ok: false, jobs: [], error: parsed.error };
    const data = parsed.data;

    const jobs: RawCandidateJob[] = (data.jobs || []).map((j) => ({
      external_job_id: j.id || null,
      title: j.title || "Untitled",
      job_url: j.jobUrl || sourceUrl,
      apply_url: j.applyUrl || j.jobUrl || null,
      location_raw: j.location || (j.isRemote ? "Remote" : null),
      work_mode_hint: j.isRemote ? "remote" : null,
      employment_type: j.employmentType || null,
      salary_raw: j.compensation?.compensationTierSummary || null,
      posted_at: j.publishedAt || null,
      description_text: j.descriptionPlain || "",
    }));
    return { ok: true, jobs };
  }

  if (provider === "workable") {
    const res = await fetchTextSafe(
      `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`,
      "application/json"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const parsed = parseJsonSafe<{
      jobs?: Array<{
        shortcode?: string;
        title?: string;
        url?: string;
        shortlink?: string;
        location?: { location_str?: string; city?: string; country?: string };
        workplace_type?: string;
        employment_type?: string;
        published_on?: string;
        description?: string;
      }>;
    }>(res.text, "Workable");
    if (!parsed.ok) return { ok: false, jobs: [], error: parsed.error };
    const data = parsed.data;

    const jobs: RawCandidateJob[] = (data.jobs || []).map((j) => ({
      external_job_id: j.shortcode || null,
      title: j.title || "Untitled",
      job_url: j.url || j.shortlink || sourceUrl,
      apply_url: j.shortlink || j.url || null,
      location_raw:
        j.location?.location_str ||
        [j.location?.city, j.location?.country].filter(Boolean).join(", ") ||
        null,
      work_mode_hint: j.workplace_type || null,
      employment_type: j.employment_type || null,
      salary_raw: null,
      posted_at: j.published_on || null,
      description_text: stripHtmlToText(j.description),
    }));
    return { ok: true, jobs };
  }

  if (provider === "smartrecruiters") {
    const res = await fetchTextSafe(
      `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100`,
      "application/json"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const parsed = parseJsonSafe<{
      content?: Array<{
        id?: string;
        name?: string;
        ref?: string;
        releasedDate?: string;
        location?: { city?: string; country?: string; remote?: boolean };
        typeOfEmployment?: { label?: string };
      }>;
    }>(res.text, "SmartRecruiters");
    if (!parsed.ok) return { ok: false, jobs: [], error: parsed.error };
    const data = parsed.data;

    const jobs: RawCandidateJob[] = (data.content || []).map((j) => ({
      external_job_id: j.id || null,
      title: j.name || "Untitled",
      job_url: `https://jobs.smartrecruiters.com/${slug}/${j.id || ""}`,
      apply_url: `https://jobs.smartrecruiters.com/${slug}/${j.id || ""}`,
      location_raw:
        [j.location?.city, j.location?.country].filter(Boolean).join(", ") ||
        (j.location?.remote ? "Remote" : null),
      work_mode_hint: j.location?.remote ? "remote" : null,
      employment_type: j.typeOfEmployment?.label || null,
      salary_raw: null,
      posted_at: j.releasedDate || null,
      description_text: "",
    }));
    return { ok: true, jobs };
  }

  if (provider === "recruitee") {
    const res = await fetchTextSafe(
      `https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`,
      "application/json"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const parsed = parseJsonSafe<{
      offers?: Array<{
        id?: number;
        title?: string;
        careers_url?: string;
        careers_apply_url?: string;
        location?: string;
        remote?: boolean;
        status?: string;
        kind?: string;
        published_at?: string;
        description?: string;
      }>;
    }>(res.text, "Recruitee");
    if (!parsed.ok) return { ok: false, jobs: [], error: parsed.error };
    const data = parsed.data;

    const jobs: RawCandidateJob[] = (data.offers || [])
      .filter((o) => o.status === "published" && o.kind !== "talent_pool")
      .map((j) => ({
        external_job_id: j.id ? String(j.id) : null,
        title: j.title || "Untitled",
        job_url: j.careers_url || sourceUrl,
        apply_url: j.careers_apply_url || j.careers_url || null,
        location_raw: j.location || (j.remote ? "Remote" : null),
        work_mode_hint: j.remote ? "remote" : null,
        employment_type: null,
        salary_raw: null,
        posted_at: j.published_at || null,
        description_text: stripHtmlToText(j.description),
      }));
    return { ok: true, jobs };
  }

  if (provider === "breezy") {
    const res = await fetchTextSafe(
      `https://${encodeURIComponent(slug)}.breezy.hr/json`,
      "application/json"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const parsed = parseJsonSafe<
      Array<{
        id?: string;
        name?: string;
        url?: string;
        published_date?: string;
        type?: { name?: string };
        location?: {
          name?: string;
          city?: string;
          country?: { name?: string };
          is_remote?: boolean;
          remote_details?: { value?: string; label?: string };
        };
      }>
    >(res.text, "Breezy");
    if (!parsed.ok) return { ok: false, jobs: [], error: parsed.error };
    const data = Array.isArray(parsed.data) ? parsed.data : [];

    const jobs: RawCandidateJob[] = data.map((j) => {
      const locParts = [j.location?.name || j.location?.city, j.location?.country?.name].filter(
        Boolean
      );
      const isRemote = Boolean(j.location?.is_remote);
      const rawLoc = locParts.join(", ") || (isRemote ? "Remote" : null);
      return {
        external_job_id: j.id || null,
        title: j.name || "Untitled",
        job_url: j.url || sourceUrl,
        apply_url: j.url || null,
        location_raw: isRemote && rawLoc && !/remote/i.test(rawLoc) ? `Remote (${rawLoc})` : rawLoc,
        work_mode_hint: isRemote ? "remote" : null,
        employment_type: j.type?.name || null,
        salary_raw: null,
        posted_at: j.published_date || null,
        description_text: j.location?.remote_details?.label || "",
      };
    });
    return { ok: true, jobs };
  }

  if (provider === "teamtailor") {
    const res = await fetchTextSafe(
      `https://${encodeURIComponent(slug)}.teamtailor.com/jobs.rss`,
      "application/rss+xml,application/xml,text/xml,*/*"
    );
    if (!res.ok) return { ok: false, jobs: [], error: res.error };

    const $ = cheerio.load(res.text, { xmlMode: true });
    const jobs: RawCandidateJob[] = [];
    $("item").each((_, el) => {
      const title = $(el).find("title").first().text().trim();
      const link = $(el).find("link").first().text().trim();
      if (!title || !link) return;
      const pubDate = $(el).find("pubDate").first().text().trim();
      const guid = $(el).find("guid").first().text().trim() || null;
      const remoteStatus = $(el).find("remoteStatus").first().text().trim();
      const locName = $(el).find("tt\\:name, name").first().text().trim();
      const locCountry = $(el).find("tt\\:country, country").first().text().trim();
      const descRaw = $(el).find("description").first().text().trim();
      const parsedDate = pubDate ? Date.parse(pubDate) : Number.NaN;
      jobs.push({
        external_job_id: guid,
        title,
        job_url: link,
        apply_url: link,
        location_raw: locName || locCountry || (/remote/i.test(remoteStatus) ? "Remote" : null),
        work_mode_hint: /remote/i.test(remoteStatus) ? "remote" : null,
        employment_type: null,
        salary_raw: null,
        posted_at: Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : null,
        description_text: stripHtmlToText(descRaw),
      });
    });
    return { ok: true, jobs };
  }

  return {
    ok: false,
    jobs: [],
    error: `ATS ${provider} chưa có public JSON API mở trực tiếp — cần Crawl4AI hoặc theo dõi qua Brave/board.`,
  };
}

const JOB_PATH_HINT_RE =
  /(tuyen-dung|tuyen_dung|tim-viec-lam|viec-lam|careers?|jobs?|openings?|positions?|recruit)/i;

const NON_JOB_LISTING_PATH_RE =
  /(\/p\d+\.html$|\/tat-ca-viec-lam|\/tuyen-dung-noi-bo|\/viec-lam\/[^/]+-(?:[clde]\d+)+\.html$|\/job-(?:region|category|tag|skill)\/|\/jobs\/tag\/|\/(?:category|tag)\/)/i;

const GENERIC_OG_SITE_NAME_RE =
  /^(laravel|php[\s_.-]*\d.*|apache.*|nginx.*|next\.?js|nuxt\.?js|react(?:\s+app)?|vue(?:\s+app)?|vite(?:\s+app)?|wordpress|drupal|joomla|shopify|webflow|document|untitled|home|homepage|website|default|localhost|about\s*us|careers?|jobs?|tuyển\s*dụng|careers-page\.com|index|welcome)$/i;

const MATERIAL_ICON_TOKENS_RE =
  /\b(attach_money|location_on|schedule|work_outline|business_center|arrow_forward|chevron_right|open_in_new|alarm|payments|place)\b/gi;

const STALE_SITEMAP_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

function extractJsonLdJobPostings(html: string, baseUrl: string): RawCandidateJob[] {
  const $ = cheerio.load(html);
  const results: RawCandidateJob[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const nodes = Array.isArray(parsed)
        ? parsed
        : typeof parsed === "object" && parsed !== null && "@graph" in parsed
          ? ((parsed as { "@graph"?: unknown[] })["@graph"] || [])
          : [parsed];

      for (const node of nodes) {
        if (typeof node !== "object" || node === null) continue;
        const rec = node as Record<string, unknown>;
        const rawType = rec["@type"];
        const isJobPosting =
          rawType === "JobPosting" ||
          (Array.isArray(rawType) && rawType.includes("JobPosting"));
        if (!isJobPosting) continue;

        const title = String(rec.title || "").trim();
        if (!title) continue;

        const rawUrl = String(rec.url || baseUrl);
        let jobUrl = baseUrl;
        try {
          jobUrl = new URL(rawUrl, baseUrl).toString();
        } catch {
          jobUrl = baseUrl;
        }

        let locationRaw: string | null = null;
        const jobLoc = rec.jobLocation as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
        const firstLoc = Array.isArray(jobLoc) ? jobLoc[0] : jobLoc;
        const addr = firstLoc?.address as Record<string, unknown> | undefined;
        if (addr) {
          locationRaw = [addr.addressLocality, addr.addressRegion, addr.addressCountry]
            .filter(Boolean)
            .join(", ");
        } else if (String(rec.jobLocationType || "").toUpperCase() === "TELECOMMUTE") {
          locationRaw = "Remote";
        }

        results.push({
          external_job_id: rec.identifier ? String(rec.identifier) : null,
          title,
          job_url: jobUrl,
          apply_url: jobUrl,
          location_raw: locationRaw,
          work_mode_hint:
            String(rec.jobLocationType || "").toUpperCase() === "TELECOMMUTE" ? "remote" : null,
          employment_type: rec.employmentType ? String(rec.employmentType) : null,
          salary_raw: null,
          posted_at: rec.datePosted ? String(rec.datePosted) : null,
          description_text: stripHtmlToText(rec.description ? String(rec.description) : ""),
        });
      }
    } catch {
      // Ignore malformed third-party JSON-LD blocks
    }
  });

  return results;
}

interface SitemapUrlEntry {
  url: string;
  lastmod: string | null;
}

async function discoverRecruitmentSitemapUrls(
  origin: string,
  robotSitemaps: string[]
): Promise<{
  primarySitemapUrl: string | null;
  checkedSitemaps: string[];
  entries: SitemapUrlEntry[];
}> {
  const queue = Array.from(
    new Set([
      ...robotSitemaps,
      `${origin}/sitemap.xml`,
      `${origin}/sitemap_index.xml`,
    ])
  );
  const visited = new Set<string>();
  const checkedSitemaps: string[] = [];
  const collected: Map<string, SitemapUrlEntry> = new Map();
  let primarySitemapUrl: string | null = null;

  while (queue.length > 0 && checkedSitemaps.length < 6) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);

    const res = await fetchTextSafe(current, "application/xml,text/xml,*/*");
    if (!res.ok || !res.text.includes("<")) continue;

    checkedSitemaps.push(current);
    if (!primarySitemapUrl) primarySitemapUrl = current;

    const $ = cheerio.load(res.text, { xmlMode: true });

    // 1. Sub-sitemaps inside a <sitemapindex>
    const subSitemaps: string[] = [];
    $("sitemap > loc").each((_, el) => {
      const loc = $(el).text().trim();
      if (loc) subSitemaps.push(loc);
    });

    if (subSitemaps.length > 0) {
      const matchingSubs = subSitemaps.filter((s) => JOB_PATH_HINT_RE.test(s));
      // Push matching recruitment sitemaps first (e.g. sitemap_tuyen_dung.xml)
      for (const sub of matchingSubs) {
        if (!visited.has(sub)) queue.unshift(sub);
      }
      continue;
    }

    // 2. Direct <url><loc> entries inside a sitemap
    $("url").each((_, el) => {
      const loc = $(el).find("loc").first().text().trim();
      const lastmod = $(el).find("lastmod").first().text().trim() || null;
      if (!loc) return;

      let parsedLoc: URL;
      try {
        parsedLoc = new URL(loc);
      } catch {
        return;
      }

      const path = parsedLoc.pathname;
      if (NON_JOB_LISTING_PATH_RE.test(path)) return;
      const isRecruitmentSpecificSitemap = JOB_PATH_HINT_RE.test(current);
      if (
        (isRecruitmentSpecificSitemap && path !== "/" && path.split("/").filter(Boolean).length >= 2) ||
        (JOB_PATH_HINT_RE.test(path) && path.split("/").filter(Boolean).length >= 2)
      ) {
        const clean = loc.replace(/\/$/, "");
        if (!collected.has(clean)) {
          collected.set(clean, { url: loc, lastmod });
        }
      }
    });
  }

  const entries = Array.from(collected.values()).sort((a, b) => {
    const ta = a.lastmod ? Date.parse(a.lastmod) : 0;
    const tb = b.lastmod ? Date.parse(b.lastmod) : 0;
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });

  return { primarySitemapUrl, checkedSitemaps, entries };
}

function extractCareersLinksFromHtml(
  html: string,
  baseUrl: string,
  careersPathname: string
): Array<{ url: string; anchorTitle: string }> {
  const $ = cheerio.load(html);
  const origin = new URL(baseUrl).origin;
  const seen = new Map<string, string>();
  const normalizedBase = careersPathname.replace(/\/+$/, "");

  $("a[href]").each((_, el) => {
    const href = $(el).attr("href")?.trim();
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
      return;
    }

    let resolved: URL;
    try {
      resolved = new URL(href, baseUrl);
    } catch {
      return;
    }

    if (resolved.origin !== origin) return;
    const path = resolved.pathname.replace(/\/+$/, "");
    if (!path || path === normalizedBase || NON_JOB_LISTING_PATH_RE.test(path)) return;

    const hasCareersBase =
      normalizedBase !== "" && normalizedBase !== "/" && JOB_PATH_HINT_RE.test(normalizedBase);
    const looksLikeChildJob =
      (normalizedBase !== "" &&
        normalizedBase !== "/" &&
        path.startsWith(`${normalizedBase}/`)) ||
      (hasCareersBase &&
        path.startsWith(`${normalizedBase}-`) &&
        path.length > normalizedBase.length + 6) ||
      (JOB_PATH_HINT_RE.test(path) && path.split("/").filter(Boolean).length >= 2);

    if (!looksLikeChildJob) return;

    const rawText = $(el)
      .text()
      .replace(MATERIAL_ICON_TOKENS_RE, " ")
      .replace(/^\s*(?:xem\s+th[eê]m|chi\s+ti[eế]t|hot|m[ớo]i)\s*[:\-–—]\s*/i, "")
      .replace(/\s*[uứ]ng\s*tuy[eể]n(?:\s+ngay)?\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    const isGenericCta =
      /^(xem\s*(chi\s*ti[eế]t|th[eê]m)|chi\s*ti[eế]t|[uứ]ng\s*tuy[eể]n(\s*ngay)?|apply(\s*now)?|learn\s*more|read\s*more|view\s*(details?|job))$/i.test(
        rawText
      );
    const text = isGenericCta ? "" : rawText.slice(0, 120);
    const cleanUrl = `${resolved.origin}${resolved.pathname}`;
    if (!seen.has(cleanUrl) || (text.length > (seen.get(cleanUrl)?.length || 0) && text.length <= 120)) {
      seen.set(cleanUrl, text);
    }
  });

  return Array.from(seen.entries()).map(([url, anchorTitle]) => ({ url, anchorTitle }));
}

export interface ProbeOptions {
  maxDetailFetches?: number;
  existingDedupeKeys?: Set<string>;
}

/**
 * Probes any ATS URL or first-party company careers page safely:
 * detects channel (ats_api / schema_jsonld / sitemap_xml / html_ssr / crawl4ai),
 * honors robots.txt + Crawl-delay, extracts jobs, and classifies fit + 21d freshness.
 */
export async function probeCompanyUrl(
  rawUrl: string,
  options: ProbeOptions = {}
): Promise<ProbeResult> {
  const startedAt = Date.now();
  const maxDetailFetches = options.maxDetailFetches ?? 5;
  const existingKeys = options.existingDedupeKeys ?? new Set<string>();

  const norm = normalizeExternalUrl(rawUrl);
  if (!norm.valid || !norm.canonicalUrl || !norm.origin || !norm.hostname || !norm.pathname) {
    throw new Error(norm.error || "URL không hợp lệ");
  }

  const origin = norm.origin;
  const websiteDomain = norm.hostname;
  const baseNotes: string[] = [];
  let blockedReason: string | null = null;
  let companyName = titleFromSlug(websiteDomain.split(".")[0] || websiteDomain);

  // 1. Check direct ATS URL match
  let ats = detectAtsFromUrl(norm.canonicalUrl);
  let detectedChannel: RecruitmentChannel = ats.atsProvider ? "ats_api" : "unknown";
  let sitemapUrl: string | null = null;
  let sitemapUrlsChecked: string[] = [];
  let schemaJsonLdCount = 0;
  let robotsFound = false;
  let robotsAllowed = true;
  let crawlDelaySeconds = 2;

  let rawJobs: RawCandidateJob[] = [];

  if (ats.atsProvider && ats.atsAccountSlug) {
    companyName = ats.companyNameHint || companyName;
    if (
      [
        "greenhouse",
        "lever",
        "ashby",
        "workable",
        "smartrecruiters",
        "recruitee",
        "breezy",
        "teamtailor",
      ].includes(ats.atsProvider)
    ) {
      baseNotes.push(`Nhận diện trực tiếp ATS API (${ats.atsProvider}/${ats.atsAccountSlug}).`);
      const apiRes = await fetchAtsJsonJobs(ats.atsProvider, ats.atsAccountSlug, norm.canonicalUrl);
      if (apiRes.ok) {
        rawJobs = apiRes.jobs;
      } else {
        const msg = `ATS API lỗi: ${apiRes.error || "Không lấy được dữ liệu"}`;
        blockedReason = msg;
        baseNotes.push(msg);
      }
    } else {
      detectedChannel = "crawl4ai";
      baseNotes.push(`Nền tảng ${ats.atsProvider} không mở JSON API công khai, khuyến nghị crawl4ai / Brave Search.`);
    }
  } else {
    // 2. Company Website Discovery Flow: robots.txt -> sitemap.xml -> Careers HTML / JSON-LD / Embedded ATS
    const robots = await fetchRobotsTxt(origin);
    robotsFound = robots.found;
    crawlDelaySeconds = robots.crawlDelaySeconds;
    robotsAllowed = isAllowedByRobots(norm.pathname, robots);

    if (robotsFound) {
      baseNotes.push(
        `robots.txt hợp lệ: Crawl-delay ${crawlDelaySeconds}s, ${robots.disallowPrefixes.length} quy tắc Disallow.`
      );
    }

    if (!robotsAllowed) {
      blockedReason = `Path ${norm.pathname} bị từ chối trong ${origin}/robots.txt (tôn trọng Disallow).`;
    } else {
      const htmlRes = await fetchTextSafe(norm.canonicalUrl);
      if (htmlRes.blockedReason) {
        blockedReason = htmlRes.blockedReason;
        detectedChannel = "crawl4ai";
        baseNotes.push(blockedReason);
      } else if (htmlRes.ok && htmlRes.text) {
        const $ = cheerio.load(htmlRes.text);
        const ogSiteName = $('meta[property="og:site_name"]').attr("content")?.trim();
        const pageTitle = $("title").text().trim();
        if (
          ogSiteName &&
          ogSiteName.length >= 2 &&
          ogSiteName.length <= 40 &&
          !GENERIC_OG_SITE_NAME_RE.test(ogSiteName)
        ) {
          companyName = ogSiteName;
        } else if (pageTitle) {
          const titleParts = pageTitle
            .split(/[|\-–—:]/)
            .map((part) => part.trim())
            .filter(
              (part) =>
                part.length >= 2 &&
                part.length <= 36 &&
                !GENERIC_OG_SITE_NAME_RE.test(part) &&
                !/tuyển dụng|career|job|việc làm/i.test(part)
            );
          const cleanName = titleParts[titleParts.length - 1];
          if (cleanName) {
            companyName = cleanName;
          }
        }

        // 2a. Embedded ATS iframe/links inside company careers page
        const embeddedAts = detectEmbeddedAtsInHtml(htmlRes.text);
        if (embeddedAts?.atsProvider && embeddedAts.atsAccountSlug) {
          ats = embeddedAts;
          detectedChannel = "ats_api";
          baseNotes.push(
            `Phát hiện trang Careers nhúng ATS ${embeddedAts.atsProvider} (${embeddedAts.atsAccountSlug}) — chuyển sang kéo API chính thức.`
          );
          const apiRes = await fetchAtsJsonJobs(
            embeddedAts.atsProvider,
            embeddedAts.atsAccountSlug,
            norm.canonicalUrl
          );
          if (apiRes.ok) rawJobs = apiRes.jobs;
        }

        // 2b. Check Schema.org JobPosting JSON-LD
        if (rawJobs.length === 0) {
          const schemaJobs = extractJsonLdJobPostings(htmlRes.text, htmlRes.finalUrl);
          schemaJsonLdCount = schemaJobs.length;
          if (schemaJobs.length > 0) {
            detectedChannel = "schema_jsonld";
            rawJobs = schemaJobs;
            baseNotes.push(`Tìm thấy ${schemaJobs.length} Schema.org JobPosting JSON-LD ngay trên trang.`);
          }
        }

        // 2c. Sitemap discovery + HTML link extraction
        if (rawJobs.length === 0) {
          const sitemapResult = await discoverRecruitmentSitemapUrls(origin, robots.sitemaps);
          sitemapUrl = sitemapResult.primarySitemapUrl;
          sitemapUrlsChecked = sitemapResult.checkedSitemaps;

          const htmlLinks = extractCareersLinksFromHtml(
            htmlRes.text,
            htmlRes.finalUrl,
            norm.pathname
          );

          const nowMs = Date.now();
          const sitemapIsAbandoned =
            sitemapResult.entries.length > 0 &&
            sitemapResult.entries.every((e) => {
              if (!e.lastmod) return false;
              const ts = Date.parse(e.lastmod);
              return Number.isFinite(ts) && nowMs - ts > STALE_SITEMAP_MAX_AGE_MS;
            });

          const activeSitemapEntries = sitemapIsAbandoned ? [] : sitemapResult.entries;
          if (sitemapIsAbandoned) {
            baseNotes.push(
              `Bỏ qua sitemap đã quá cũ (>180 ngày không cập nhật) tại ${sitemapUrlsChecked.join(", ")}.`
            );
          }

          const merged = new Map<
            string,
            { url: string; lastmod: string | null; anchorTitle: string }
          >();

          for (const item of activeSitemapEntries) {
            const key = item.url.replace(/\/+$/, "");
            merged.set(key, {
              url: item.url,
              lastmod: item.lastmod,
              anchorTitle: titleFromSlug(new URL(item.url).pathname),
            });
          }

          for (const link of htmlLinks) {
            const key = link.url.replace(/\/+$/, "");
            const existing = merged.get(key);
            merged.set(key, {
              url: link.url,
              lastmod: existing?.lastmod || null,
              anchorTitle:
                link.anchorTitle && link.anchorTitle.length > 4
                  ? link.anchorTitle
                  : existing?.anchorTitle || titleFromSlug(new URL(link.url).pathname),
            });
          }

          if (activeSitemapEntries.length > 0) {
            detectedChannel = "sitemap_xml";
            baseNotes.push(
              `Tìm thấy ${activeSitemapEntries.length} URL tuyển dụng trong sitemap (${sitemapUrlsChecked.join(", ")}).`
            );
          } else if (htmlLinks.length > 0) {
            detectedChannel = "html_ssr";
            baseNotes.push(`Tìm thấy ${htmlLinks.length} liên kết việc làm trực tiếp trong HTML SSR.`);
          } else {
            // Downgrade empty non-ATS sites to crawl4ai so Round-Robin stops re-crawling
            // dead/SPA pages every 30 minutes until a browser worker or manual URL fix is ready.
            detectedChannel = "crawl4ai";
            const visibleTextLen = stripHtmlToText(htmlRes.text).length;
            baseNotes.push(
              visibleTextLen < 400
                ? "Trang có ít nội dung HTML tĩnh (có thể là SPA render JS) — cần Crawl4AI."
                : "Chưa tìm thấy danh sách job con trong sitemap hoặc liên kết HTML."
            );
          }

          const mergedList = Array.from(merged.values()).sort((a, b) => {
            const ta = a.lastmod ? Date.parse(a.lastmod) : 0;
            const tb = b.lastmod ? Date.parse(b.lastmod) : 0;
            return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
          });

          // Enrich up to N newest jobs matching dev/relevant titles politely honoring Crawl-delay
          let detailFetched = 0;
          for (const entry of mergedList) {
            const path = new URL(entry.url).pathname;
            let detailTitle = entry.anchorTitle;
            let detailDesc = "";
            let detailLocation: string | null = null;
            let detailPostedAt = entry.lastmod;

            const isPotentialDevSlug =
              /(react|next|nest|node|typescript|javascript|frontend|front-end|backend|back-end|fullstack|full-stack|mobile|developer|engineer|lap-trinh)/i.test(
                `${entry.url} ${entry.anchorTitle}`
              );

            if (
              detailFetched < maxDetailFetches &&
              isPotentialDevSlug &&
              isAllowedByRobots(path, robots)
            ) {
              if (detailFetched > 0) {
                await SLEEP(Math.min(crawlDelaySeconds, 2) * 1000);
              }
              const detailRes = await fetchTextSafe(entry.url);
              if (detailRes.ok && detailRes.text) {
                detailFetched += 1;
                const jsonLdDetail = extractJsonLdJobPostings(detailRes.text, detailRes.finalUrl)[0];
                if (jsonLdDetail) {
                  detailTitle = jsonLdDetail.title || detailTitle;
                  detailDesc = jsonLdDetail.description_text || "";
                  detailLocation = jsonLdDetail.location_raw;
                  detailPostedAt = jsonLdDetail.posted_at || detailPostedAt;
                } else {
                  const $d = cheerio.load(detailRes.text);
                  const h1Text = $d("h1").first().text().replace(/\s+/g, " ").trim();
                  if (h1Text && h1Text.length <= 120) detailTitle = h1Text;
                  $d("header, nav, footer, script, style, noscript").remove();
                  const mainText = ($d("main").text() || $d("article").text() || $d("body").text())
                    .replace(/\s+/g, " ")
                    .trim();
                  detailDesc = mainText.slice(0, 3000);
                }
              }
            }

            rawJobs.push({
              external_job_id: path.split("/").filter(Boolean).pop() || null,
              title: detailTitle,
              job_url: entry.url,
              apply_url: entry.url,
              location_raw: detailLocation,
              work_mode_hint: null,
              employment_type: null,
              salary_raw: null,
              posted_at: detailPostedAt,
              description_text: detailDesc || null,
            });
          }
        }
      } else {
        baseNotes.push(`Không thể truy cập trang (${htmlRes.error || "lỗi không xác định"}).`);
      }
    }
  }

  const isVietnamHost = websiteDomain.endsWith(".vn") || websiteDomain.endsWith(".com.vn");
  const jobs: ProbeJobPreview[] = [];

  for (const job of rawJobs) {
    const dedupeKey = await buildDedupeKey(
      job.job_url,
      job.external_job_id,
      companyName,
      job.title
    );
    const classification = classifyJobRelevance({
      companyName,
      title: job.title,
      description: job.description_text,
      locationRaw: job.location_raw,
      postedAt: job.posted_at,
      workModeHint: job.work_mode_hint,
      defaultVietnamCompany: !ats.atsProvider && isVietnamHost,
    });

    jobs.push({
      external_job_id: job.external_job_id,
      title: job.title,
      job_url: job.job_url,
      apply_url: job.apply_url,
      location_raw: job.location_raw,
      location_city: classification.locationCity,
      work_mode: classification.workMode,
      employment_type: job.employment_type,
      salary_raw: job.salary_raw,
      posted_at: job.posted_at,
      description_text: job.description_text ? job.description_text.slice(0, 2500) : null,
      tech_tags: classification.techTags,
      dedupe_key: dedupeKey,
      cross_source_key: classification.crossSourceKey,
      kept: classification.kept,
      filter_reason: classification.reason,
      is_fresh_21d: classification.isFresh21d,
      age_days: classification.ageDays,
      already_in_db: existingKeys.has(dedupeKey),
    });
  }

  const fingerprintInput = jobs
    .map((j) => `${j.dedupe_key}:${j.posted_at || ""}:${j.title}`)
    .sort()
    .join("\n");
  const contentHash = await sha256Hex(fingerprintInput || norm.canonicalUrl);

  const keptCount = jobs.filter((j) => j.kept).length;
  const fresh21dCount = jobs.filter((j) => j.is_fresh_21d).length;
  const alreadyInDbCount = jobs.filter((j) => j.already_in_db).length;

  return {
    ok: !blockedReason,
    inputUrl: rawUrl,
    canonicalUrl: norm.canonicalUrl,
    websiteDomain: ats.atsProvider ? ats.atsAccountSlug || websiteDomain : websiteDomain,
    websiteUrl: origin,
    careersUrl: norm.canonicalUrl,
    sitemapUrl,
    companySlug:
      slugifyText(
        ats.atsProvider ? `${ats.atsProvider}-${ats.atsAccountSlug || companyName}` : websiteDomain
      ) || `company-${Date.now()}`,
    companyName,
    platformCode: ats.platformCode,
    detectedChannel,
    atsProvider: ats.atsProvider,
    atsAccountSlug: ats.atsAccountSlug,
    crawlDelaySeconds,
    robotsFound,
    robotsAllowed,
    sitemapUrlsChecked,
    schemaJsonLdCount,
    contentHash,
    blockedReason,
    notes: baseNotes,
    stats: {
      totalExtracted: jobs.length,
      keptCount,
      droppedCount: jobs.length - keptCount,
      fresh21dCount,
      alreadyInDbCount,
      newVsDbCount: jobs.length - alreadyInDbCount,
      durationMs: Date.now() - startedAt,
    },
    jobs,
  };
}
