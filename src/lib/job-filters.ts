import { sha256Hex, slugifyText } from "./url-safety";

const CLOSED_JOB_PATTERNS = [
  /\bapplications?\s+closed\b/i,
  /\bposition\s+(?:is\s+)?filled\b/i,
  /\bno\s+longer\s+accepting\b/i,
  /\bđã\s+hết\s+hạn\b/i,
  /\bngừng\s+nhận\s+hồ\s+sơ\b/i,
  /\bđã\s+đóng\b/i,
];

const NON_IT_PATTERNS = [
  /\bsales\b/i,
  /\bbusiness development\b/i,
  /\baccount executive\b/i,
  /\bcustomer success\b/i,
  /\brecruiter\b/i,
  /\btalent acquisition\b/i,
  /\bhuman resources\b/i,
  /\bmarketing\b/i,
  /\bvoice talent\b/i,
  /\bquality control specialist\b/i,
  /\bdata annotation\b/i,
  /\baccountant\b/i,
  /\blegal\b/i,
  /\bcounsel\b/i,
  /\bvideo editor\b/i,
  /\binstructor\b/i,
  /\blecturer\b/i,
  /\bteacher\b/i,
  /\bveterinarian\b/i,
  /\breal estate\b/i,
  /\bdataops\b/i,
  /\bmlops\b/i,
  /\bmachine learning\b/i,
  /\bdevops\b/i,
  /\bsre\b/i,
  /\bsecops\b/i,
  /\bvalidator\b/i,
  /\btee specialist\b/i,
  /\bproduct owner\b/i,
  /\bproject management\b/i,
  /\bproject manager\b/i,
  /\bkiến trúc sư trưởng\b/i,
  /\bhành chính\b/i,
  /\bkế toán\b/i,
  /\bnhân sự\b/i,
  /\bkinh doanh\b/i,
  /\bbán hàng\b/i,
  /\bnông nghiệp\b/i,
];

const BARE_SKILL_TAG_TITLES = new Set([
  "react",
  "reactjs",
  "react native",
  "react-native",
  "next",
  "nextjs",
  "next.js",
  "nest",
  "nestjs",
  "nest.js",
  "node",
  "nodejs",
  "node.js",
  "javascript",
  "typescript",
  "redux",
  "graphql",
  "tailwind",
  "full stack",
  "fullstack",
  "full-stack",
  "front end",
  "frontend",
  "front-end",
  "back end",
  "backend",
  "back-end",
  "mobile",
  "web",
  "remote almost anywhere",
]);

const SENIORITY_EXCLUSION_PATTERNS = [
  /\bsenior\b/i,
  /\bsr\.?\b/i,
  /\blead\b/i,
  /\bprincipal\b/i,
  /\bstaff\b/i,
  /\bmanager\b/i,
  /\bdirector\b/i,
  /\bhead of\b/i,
  /\barchitect\b/i,
  /\bvp\b/i,
  /\bchief\b/i,
  /\bintern\b/i,
  /\bthực tập\b/i,
];

const TARGET_STACK_KEYWORDS: Array<{ tag: string; pattern: RegExp }> = [
  { tag: "react-native", pattern: /\breact[\s.-]?native\b/i },
  { tag: "expo", pattern: /\bexpo\b/i },
  { tag: "nextjs", pattern: /\bnext(\.js|js)\b/i },
  { tag: "react", pattern: /\breact(\.js|js)?\b/i },
  { tag: "nestjs", pattern: /\bnest(\.js|js)\b/i },
  { tag: "nodejs", pattern: /\bnode(\.js|js)?\b/i },
  { tag: "typescript", pattern: /\btypescript\b/i },
  { tag: "javascript", pattern: /\bjavascript\b/i },
  { tag: "fullstack", pattern: /\bfull[\s-]?stack\b/i },
  { tag: "frontend", pattern: /\bfront[\s-]?end\b/i },
  { tag: "backend", pattern: /\bback[\s-]?end\b/i },
  { tag: "mobile", pattern: /\bmobile\b/i },
  { tag: "tailwind", pattern: /\btailwind/i },
  { tag: "postgresql", pattern: /\bpostgres(ql)?\b/i },
  { tag: "docker", pattern: /\bdocker\b/i },
  { tag: "graphql", pattern: /\bgraphql\b/i },
  { tag: "redux", pattern: /\bredux\b/i },
];

const UNRELATED_STACK_ONLY = [
  /\bjava\b/i,
  /\b\.net\b/i,
  /\bc#\b/i,
  /\bc\+\+\b/i,
  /\bgolang\b/i,
  /\b\(\s*go\s*\)/i,
  /\brust\b/i,
  /\bruby(?:\s+on\s+rails)?\b/i,
  /\bswift\b/i,
  /\bkotlin\b/i,
  /\bflutter\b/i,
  /\bphp\b/i,
  /\blaravel\b/i,
  /\bpython\b/i,
  /\bsap\b/i,
  /\bsalesforce\b/i,
  /\bodoo\b/i,
  /\bunity\b/i,
  /\bunreal\b/i,
  /\bembedded\b/i,
  /\bfirmware\b/i,
];

const CORE_LANG_TARGET_RE =
  /\b(react[\s.-]?native|react(\.js|js)?|next(\.js|js)|nest(\.js|js)|node(\.js|js)?|typescript|javascript)\b/i;

const BLOCKED_REMOTE_COUNTRIES = [
  /\bremote\s+in\s+(?!vietnam|apac|asia|worldwide|anywhere|global)/i,
  /\b(us|usa|uk|europe|emea|latam|canada|india|philippines|ukraine|slovakia|poland|germany)\s+only\b/i,
  /\b(riyadh|chicago|delhi|london|berlin|new york|san francisco|toronto|sydney)\b/i,
];

export interface LocationClassification {
  locationCity: string;
  isVietnamEligible: boolean;
  workMode: "remote" | "hybrid" | "onsite" | "unknown";
}

export function detectLocationCity(
  locationRaw: string | null | undefined,
  workModeHint?: string | null
): LocationClassification {
  const raw = (locationRaw || "").trim();
  const lower = raw.toLowerCase();
  const modeLower = (workModeHint || "").toLowerCase();

  let workMode: LocationClassification["workMode"] = "unknown";
  if (lower.includes("remote") || modeLower.includes("remote")) {
    workMode = "remote";
  } else if (lower.includes("hybrid") || modeLower.includes("hybrid")) {
    workMode = "hybrid";
  } else if (lower.includes("onsite") || lower.includes("on-site") || modeLower.includes("onsite")) {
    workMode = "onsite";
  }

  if (BLOCKED_REMOTE_COUNTRIES.some((pattern) => pattern.test(raw))) {
    return { locationCity: "international_restricted", isVietnamEligible: false, workMode };
  }

  if (
    /hồ chí minh|ho chi minh|\bhcm\b|\bhcmc\b|sài gòn|saigon|thủ đức|bình thạnh|quận\s*\d+/i.test(
      raw
    )
  ) {
    return { locationCity: "hcm", isVietnamEligible: true, workMode };
  }

  if (/hà nội|ha noi|hanoi/i.test(raw)) {
    return {
      locationCity: "hanoi",
      isVietnamEligible: workMode === "remote",
      workMode,
    };
  }

  if (/đà nẵng|da nang|danang/i.test(raw)) {
    return {
      locationCity: "danang",
      isVietnamEligible: workMode === "remote",
      workMode,
    };
  }

  if (/vietnam|việt nam/i.test(raw)) {
    return { locationCity: "vietnam_other", isVietnamEligible: true, workMode };
  }

  if (
    /\bremote\b/i.test(raw) &&
    (!raw.includes(" in ") || /worldwide|anywhere|global|apac|asia|vietnam/i.test(raw))
  ) {
    return { locationCity: "remote", isVietnamEligible: true, workMode: "remote" };
  }

  return { locationCity: raw ? "other" : "unknown", isVietnamEligible: false, workMode };
}

export function extractTechTags(text: string): string[] {
  const found: string[] = [];
  for (const item of TARGET_STACK_KEYWORDS) {
    if (item.pattern.test(text)) {
      found.push(item.tag);
    }
  }
  return Array.from(new Set(found));
}

export function buildCrossSourceKey(companyName: string, title: string): string {
  const normCompany = slugifyText(companyName || "unknown", 48);
  const normTitle = slugifyText(title || "untitled", 80);
  return `${normCompany}::${normTitle}`;
}

export async function buildDedupeKey(
  jobUrl: string,
  externalJobId: string | null,
  companyName: string,
  title: string
): Promise<string> {
  const basis = jobUrl.trim() || `${companyName}|${title}|${externalJobId ?? ""}`;
  const hash = await sha256Hex(basis);
  return hash.slice(0, 40);
}

export interface JobClassificationOutput {
  kept: boolean;
  reason: string;
  locationCity: string;
  workMode: string;
  isVietnamEligible: boolean;
  ageDays: number | null;
  isFresh21d: boolean;
  techTags: string[];
  crossSourceKey: string;
}

/**
 * Applies the same Junior (<= 2 yrs) JS/TS/React/RN/Next/Nest + HCM/Remote-VN
 * + 21-day freshness policy used by WF02/WF04 so live probe results match DB filters.
 */
export function classifyJobRelevance(params: {
  companyName: string;
  title: string;
  description?: string | null;
  locationRaw?: string | null;
  postedAt?: string | null;
  workModeHint?: string | null;
  defaultVietnamCompany?: boolean;
}): JobClassificationOutput {
  const {
    companyName,
    title,
    description,
    locationRaw,
    postedAt,
    workModeHint,
    defaultVietnamCompany = false,
  } = params;

  const titleTechTags = extractTechTags(title);
  const descTechTags = extractTechTags(description || "");
  const techTags = Array.from(new Set([...titleTechTags, ...descTechTags]));
  const crossSourceKey = buildCrossSourceKey(companyName, title);
  const normalizedTitleKey = title
    .toLowerCase()
    .replace(/[^a-z0-9.\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let location = detectLocationCity(locationRaw, workModeHint);
  if (!location.isVietnamEligible && defaultVietnamCompany && location.locationCity === "unknown") {
    location = {
      locationCity: "hcm",
      isVietnamEligible: true,
      workMode: location.workMode === "unknown" ? "onsite" : location.workMode,
    };
  }

  let ageDays: number | null = null;
  let isFresh21d = true;
  if (postedAt) {
    const parsedDate = Date.parse(postedAt);
    if (!Number.isNaN(parsedDate)) {
      ageDays = Math.max(0, Math.floor((Date.now() - parsedDate) / (24 * 60 * 60 * 1000)));
      isFresh21d = ageDays <= 21;
    }
  }

  if (CLOSED_JOB_PATTERNS.some((pattern) => pattern.test(title))) {
    return {
      kept: false,
      reason: "Loại: tin đã đóng / ngừng nhận hồ sơ",
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: location.isVietnamEligible,
      ageDays,
      isFresh21d,
      techTags,
      crossSourceKey,
    };
  }

  if (BARE_SKILL_TAG_TITLES.has(normalizedTitleKey)) {
    return {
      kept: false,
      reason: "Loại: tiêu đề dạng thẻ kỹ năng/danh mục, không phải tin tuyển dụng",
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: location.isVietnamEligible,
      ageDays,
      isFresh21d,
      techTags,
      crossSourceKey,
    };
  }

  if (NON_IT_PATTERNS.some((pattern) => pattern.test(title))) {
    return {
      kept: false,
      reason: "Loại: vị trí phi kỹ thuật / non-IT",
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: location.isVietnamEligible,
      ageDays,
      isFresh21d,
      techTags,
      crossSourceKey,
    };
  }

  if (SENIORITY_EXCLUSION_PATTERNS.some((pattern) => pattern.test(title))) {
    return {
      kept: false,
      reason: "Loại: cấp bậc Senior/Lead/Manager/Intern",
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: location.isVietnamEligible,
      ageDays,
      isFresh21d,
      techTags,
      crossSourceKey,
    };
  }

  if (!location.isVietnamEligible) {
    return {
      kept: false,
      reason: `Loại: khu vực ngoài phạm vi TP.HCM / Remote VN (${locationRaw || "không rõ"})`,
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: false,
      ageDays,
      isFresh21d,
      techTags,
      crossSourceKey,
    };
  }

  if (!isFresh21d) {
    return {
      kept: false,
      reason: `Tin cũ (${ageDays} ngày > 21 ngày)`,
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: true,
      ageDays,
      isFresh21d: false,
      techTags,
      crossSourceKey,
    };
  }

  const hasTargetStack = techTags.length > 0;
  const hasCoreLangInTitle = CORE_LANG_TARGET_RE.test(title);
  const hasGenericDevRole =
    /\b(software|developer|engineer|lập trình|web|mobile|fullstack|frontend|backend)\b/i.test(
      title
    );

  // Check explicit stack contradictions on title first so footer mentions (e.g. React/Node)
  // never rescue a Golang/Java/.NET/PHP/Python/Flutter listing.
  if (!hasCoreLangInTitle && UNRELATED_STACK_ONLY.some((pattern) => pattern.test(title))) {
    return {
      kept: false,
      reason: "Loại: lệch stack trên tiêu đề (Java/.NET/PHP/Python/Go/Flutter/Mobile Native)",
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: true,
      ageDays,
      isFresh21d,
      techTags: titleTechTags,
      crossSourceKey,
    };
  }

  if (!hasTargetStack && !hasGenericDevRole) {
    return {
      kept: false,
      reason: "Loại: tiêu đề không phải vị trí lập trình phù hợp",
      locationCity: location.locationCity,
      workMode: location.workMode,
      isVietnamEligible: true,
      ageDays,
      isFresh21d,
      techTags,
      crossSourceKey,
    };
  }

  const reason = hasTargetStack
    ? `Đạt chuẩn: khớp stack [${techTags.slice(0, 4).join(", ")}] tại ${location.locationCity}`
    : `Tiềm năng: dev/engineer tại ${location.locationCity} (chờ AI chấm chi tiết)`;

  return {
    kept: true,
    reason,
    locationCity: location.locationCity,
    workMode: location.workMode,
    isVietnamEligible: true,
    ageDays,
    isFresh21d,
    techTags,
    crossSourceKey,
  };
}
