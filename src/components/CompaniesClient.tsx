"use client";

import { useState, type FormEvent } from "react";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
} from "lucide-react";
import { AppShell } from "./AppShell";
import { ChannelBadge, FreshnessBadge, RelativeDateText } from "./StatusBadges";
import type { CompanyRow, ProbeResult } from "@/lib/types";
import { resolveAtsBoardUrl } from "@/lib/url-safety";

interface CompaniesApiResponse {
  ok: boolean;
  total: number;
  page: number;
  limit: number;
  companies: CompanyRow[];
  error?: string;
}

interface ProbeApiResponse {
  ok: boolean;
  action: "preview" | "save";
  probe?: ProbeResult;
  saved?: {
    companyId: number;
    changed: boolean;
    keptSubmitted: number;
    newJobsInserted: number;
    updatedJobs: number;
    sightingsRecorded: number;
  };
  error?: string;
}

const SAMPLE_URLS = [
  { label: "HomeNest (Sitemap XML)", url: "https://homenest.com.vn/tuyen-dung" },
  { label: "Ninja Van (Lever ATS)", url: "https://jobs.lever.co/ninjavan" },
  { label: "WorldQuant (Greenhouse)", url: "https://boards.greenhouse.io/worldquant" },
];

export function CompaniesClient() {
  // Live Probe state
  const [probeUrl, setProbeUrl] = useState("https://homenest.com.vn/tuyen-dung");
  const [probing, setProbing] = useState(false);
  const [savingProbe, setSavingProbe] = useState(false);
  const [probeData, setProbeData] = useState<ProbeResult | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [showDropped, setShowDropped] = useState(false);

  // Tracked Companies filters
  const [channelFilter, setChannelFilter] = useState("all");
  const [crawlFilter, setCrawlFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);

  const listUrl = `/api/companies?${new URLSearchParams({
    channel: channelFilter,
    crawl: crawlFilter,
    q: searchQuery,
    page: String(page),
    limit: "25",
  }).toString()}`;

  const {
    data: listData,
    loading: loadingList,
    error: listError,
    reload: loadCompanies,
    setData: setListData,
  } = useQueryFetch<CompaniesApiResponse>(
    listUrl,
    "Lỗi kết nối /api/companies"
  );

  const companies = listData?.companies || [];
  const totalCompanies = listData?.total || 0;

  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [addingManual, setAddingManual] = useState(false);

  async function runProbe(action: "preview" | "save", overrideUrl?: string) {
    const targetUrl = (overrideUrl || probeUrl).trim();
    if (!targetUrl) return;
    if (overrideUrl) setProbeUrl(overrideUrl);

    if (action === "preview") {
      setProbing(true);
      setSaveMessage(null);
    } else {
      setSavingProbe(true);
    }
    setProbeError(null);

    try {
      const res = await fetch("/api/companies/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: targetUrl, action, maxDetailFetches: 5 }),
      });
      const json = (await res.json()) as ProbeApiResponse;
      if (json.probe) {
        setProbeData(json.probe);
      }
      if (!res.ok || !json.ok) {
        setProbeError(json.error || "Probe thất bại");
        return;
      }
      if (action === "save" && json.saved) {
        setSaveMessage(
          `Đã lưu công ty #${json.saved.companyId}: gửi ${json.saved.keptSubmitted} job phù hợp (mới: ${json.saved.newJobsInserted}, cập nhật: ${json.saved.updatedJobs}, ghi nhận ${json.saved.sightingsRecorded} sightings).`
        );
        loadCompanies();
      }
    } catch {
      setProbeError("Lỗi mạng khi gọi /api/companies/probe");
    } finally {
      setProbing(false);
      setSavingProbe(false);
    }
  }

  async function toggleCompanyCrawl(company: CompanyRow) {
    try {
      const res = await fetch(`/api/companies/${company.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crawl_enabled: !company.crawl_enabled }),
      });
      const json = (await res.json()) as { ok: boolean; company?: CompanyRow };
      if (res.ok && json.ok && json.company) {
        setListData((prev) =>
          prev
            ? {
                ...prev,
                companies: prev.companies.map((c) =>
                  c.id === company.id ? { ...c, ...json.company } : c
                ),
              }
            : prev
        );
      }
    } catch {
      // Ignore transient UI error; user can retry
    }
  }

  async function resetCompanyErrors(company: CompanyRow) {
    try {
      const res = await fetch(`/api/companies/${company.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset_failures: true, crawl_enabled: true }),
      });
      if (res.ok) loadCompanies();
    } catch {
      // Ignore
    }
  }

  async function handleManualAdd(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newUrl.trim()) return;
    setAddingManual(true);
    try {
      const res = await fetch("/api/companies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName, careers_url: newUrl }),
      });
      if (res.ok) {
        setNewName("");
        setNewUrl("");
        loadCompanies();
      }
    } finally {
      setAddingManual(false);
    }
  }

  const visibleProbeJobs = probeData
    ? showDropped
      ? probeData.jobs
      : probeData.jobs.filter((j) => j.kept)
    : [];

  return (
    <AppShell
      title="Kho Công Ty & Live Company Probe"
      subtitle="Kiểm chứng thực tế trang tuyển dụng của bất kỳ doanh nghiệp nào (ATS API, robots.txt, sitemap.xml, JSON-LD) rồi đưa vào theo dõi Round-Robin."
    >
      {/* Live Probe Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <FlaskConical className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Live Company Probe (Kiểm chứng tức thì)
              </h2>
              <p className="text-xs text-slate-500">
                Tự nhận diện ATS API / đọc robots.txt + sitemap.xml + HTML SSR / đối chiếu độ tươi &le; 21 ngày &amp; tech stack.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_URLS.map((sample) => (
              <button
                key={sample.url}
                type="button"
                onClick={() => void runProbe("preview", sample.url)}
                disabled={probing}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Thử: {sample.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runProbe("preview");
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            value={probeUrl}
            onChange={(e) => setProbeUrl(e.target.value)}
            placeholder="Dán link /tuyen-dung, /careers hoặc ATS board (ví dụ: https://homenest.com.vn/tuyen-dung)"
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={probing || !probeUrl.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {probing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            <span>{probing ? "Đang dò kênh..." : "Kiểm tra thực tế"}</span>
          </button>

          {probeData && (
            <button
              type="button"
              onClick={() => void runProbe("save")}
              disabled={savingProbe}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {savingProbe ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>{savingProbe ? "Đang lưu DB..." : "Lưu công ty & Sync jobs"}</span>
            </button>
          )}
        </form>

        {probeError && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{probeError}</span>
          </div>
        )}

        {saveMessage && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{saveMessage}</span>
          </div>
        )}

        {probeData && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {probeData.companyName}
                  </span>
                  <ChannelBadge channel={probeData.detectedChannel} />
                  <span className="rounded bg-slate-200/70 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                    {probeData.platformCode}
                  </span>
                  <span className="font-mono text-xs text-slate-500">
                    {probeData.stats.durationMs}ms
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Domain: <strong>{probeData.websiteDomain}</strong> · Robots:{" "}
                  {probeData.robotsFound
                    ? `${probeData.robotsAllowed ? "Cho phép" : "Bị chặn Disallow"} (Crawl-delay ${probeData.crawlDelaySeconds}s)`
                    : "Không có robots.txt"}
                  {probeData.sitemapUrl && ` · Sitemap: ${probeData.sitemapUrl}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded bg-white px-2.5 py-1 border border-slate-200">
                  Bóc được: <strong>{probeData.stats.totalExtracted}</strong>
                </span>
                <span className="rounded bg-emerald-50 px-2.5 py-1 border border-emerald-200 text-emerald-700">
                  Phù hợp giữ lại: <strong>{probeData.stats.keptCount}</strong>
                </span>
                <span className="rounded bg-indigo-50 px-2.5 py-1 border border-indigo-200 text-indigo-700">
                  Tươi &le;21d: <strong>{probeData.stats.fresh21dCount}</strong>
                </span>
                <span className="rounded bg-amber-50 px-2.5 py-1 border border-amber-200 text-amber-800">
                  Chưa có trong DB: <strong>{probeData.stats.newVsDbCount}</strong>
                </span>
              </div>
            </div>

            {probeData.blockedReason && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{probeData.blockedReason}</span>
              </div>
            )}

            {probeData.notes.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
                {probeData.notes.map((n, idx) => (
                  <li key={idx}>{n}</li>
                ))}
              </ul>
            )}

            <div className="mt-3 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Hiển thị {visibleProbeJobs.length} / {probeData.jobs.length} vị trí
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showDropped}
                  onChange={(e) => setShowDropped(e.target.checked)}
                />
                <span>Hiện cả tin bị bộ lọc loại ({probeData.stats.droppedCount})</span>
              </label>
            </div>

            <div className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Vị trí</th>
                    <th className="px-3 py-2 font-medium">Khu vực &amp; Stack</th>
                    <th className="px-3 py-2 font-medium">Độ tươi</th>
                    <th className="px-3 py-2 font-medium">Kết quả lọc / DB</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleProbeJobs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                        Không có tin nào khớp bộ lọc hiển thị hiện tại. Thử bật &ldquo;Hiện cả tin bị bộ lọc loại&rdquo; để kiểm tra toàn bộ.
                      </td>
                    </tr>
                  ) : (
                    visibleProbeJobs.map((job) => (
                      <tr key={job.dedupe_key} className="hover:bg-slate-50">
                        <td className="px-3 py-2">
                          <a
                            href={job.job_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-slate-900 hover:text-indigo-600"
                          >
                            <span>{job.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
                          </a>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-400 truncate max-w-xs">
                            {job.job_url}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="text-slate-700">
                            {job.location_city || "unknown"}
                            {job.location_raw ? ` (${job.location_raw})` : ""}
                          </div>
                          {job.tech_tags.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {job.tech_tags.slice(0, 5).map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <FreshnessBadge postedAt={job.posted_at} />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-col gap-1">
                            <span
                              className={`font-medium ${
                                job.kept ? "text-emerald-700" : "text-slate-500"
                              }`}
                            >
                              {job.filter_reason}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {job.already_in_db ? "✓ Đã có trong DB" : "★ Tin mới chưa lưu"}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Tracked Companies Table + Manual Add */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Danh sách Doanh nghiệp Đang Theo dõi ({totalCompanies})
            </h2>
            <p className="text-xs text-slate-500">
              Mỗi công ty được gắn rõ kênh thu thập gốc và chu kỳ Round-Robin.
            </p>
          </div>

          <form onSubmit={handleManualAdd} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tên công ty..."
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-slate-500 focus:outline-none"
            />
            <input
              type="text"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://company.com/careers"
              className="w-56 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={addingManual || !newName.trim() || !newUrl.trim()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm nhanh</span>
            </button>
          </form>
        </div>

        {/* Filter Bar */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm tên công ty, domain, slug..."
            className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-slate-500 focus:outline-none"
          />

          <select
            value={channelFilter}
            onChange={(e) => {
              setChannelFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Tất cả kênh</option>
            <option value="ats_api">ATS API</option>
            <option value="sitemap_xml">Sitemap XML</option>
            <option value="schema_jsonld">Schema JSON-LD</option>
            <option value="html_ssr">HTML SSR</option>
            <option value="crawl4ai">Crawl4AI / SPA</option>
            <option value="board_only">Chỉ đăng sàn</option>
            <option value="unknown">Chưa phân loại</option>
          </select>

          <select
            value={crawlFilter}
            onChange={(e) => {
              setCrawlFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Mọi trạng thái crawl</option>
            <option value="enabled">Đang bật quét</option>
            <option value="disabled">Đang tắt</option>
            <option value="failing">Đang báo lỗi</option>
          </select>

          <button
            type="button"
            onClick={() => void loadCompanies()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
            <span>Tải lại</span>
          </button>
        </div>

        {listError ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            {listError}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Doanh nghiệp / Domain</th>
                  <th className="px-3 py-2.5 font-medium">Kênh tuyển dụng</th>
                  <th className="px-3 py-2.5 font-medium">Job tươi (&le;21d)</th>
                  <th className="px-3 py-2.5 font-medium">Lần quét cuối</th>
                  <th className="px-3 py-2.5 font-medium">Auto-Crawl</th>
                  <th className="px-3 py-2.5 font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingList ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                      Đang tải danh sách công ty...
                    </td>
                  </tr>
                ) : companies.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                      Không có công ty nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  companies.map((company) => (
                    <tr key={company.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{company.name}</div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-mono">{company.website_domain || company.slug}</span>
                          {company.careers_url && (
                            <a
                              href={company.careers_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
                            >
                              <span>Careers</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        {company.last_error && (
                          <div className="mt-1 text-[11px] text-rose-600">
                            Lỗi ({company.consecutive_failures}): {company.last_error}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <ChannelBadge channel={company.recruitment_channel} />
                          {company.ats_provider && (
                            <span className="font-mono text-[10px] text-slate-500">
                              {company.ats_provider}/{company.ats_account_slug}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <strong className="text-slate-900">{company.fresh_jobs_21d ?? 0}</strong>
                        <span className="text-slate-400"> / {company.open_jobs_count} mở</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        <RelativeDateText iso={company.last_crawled_at} />
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => void toggleCompanyCrawl(company)}
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
                            company.crawl_enabled
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-100 text-slate-600"
                          }`}
                        >
                          {company.crawl_enabled ? "Bật" : "Tắt"}
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {(company.careers_url ||
                            resolveAtsBoardUrl(
                              company.ats_provider,
                              company.ats_account_slug
                            ) ||
                            company.website_url) && (
                            <button
                              type="button"
                              onClick={() =>
                                void runProbe(
                                  "preview",
                                  company.careers_url ||
                                    resolveAtsBoardUrl(
                                      company.ats_provider,
                                      company.ats_account_slug
                                    ) ||
                                    company.website_url ||
                                    ""
                                )
                              }
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Probe
                            </button>
                          )}
                          {company.consecutive_failures > 0 && (
                            <button
                              type="button"
                              onClick={() => void resetCompanyErrors(company)}
                              title="Reset lỗi và bật lại"
                              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-100"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Reset lỗi</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
          <span>
            Trang {page} · Tổng {totalCompanies} công ty
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={page * 25 >= totalCompanies}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Sau
            </button>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
