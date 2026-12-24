"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
} from "lucide-react";
import { AppShell } from "./AppShell";
import { useAuthSession } from "./AuthSessionProvider";
import { ChannelBadge, FreshnessBadge, RelativeDateText } from "./StatusBadges";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import { formatLocationLabel } from "@/lib/labels";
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
  { label: "Thử web VN: HomeNest", url: "https://homenest.com.vn/tuyen-dung" },
  { label: "Thử cổng quốc tế: Ninja Van", url: "https://jobs.lever.co/ninjavan" },
  { label: "Thử cổng quốc tế: WorldQuant", url: "https://boards.greenhouse.io/worldquant" },
];

export function CompaniesClient() {
  // Kiểm tra nhanh trang tuyển dụng
  const [probeUrl, setProbeUrl] = useState("https://homenest.com.vn/tuyen-dung");
  const [probing, setProbing] = useState(false);
  const [savingProbe, setSavingProbe] = useState(false);
  const [probeData, setProbeData] = useState<ProbeResult | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [showDropped, setShowDropped] = useState(false);

  // Bộ lọc danh sách công ty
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
    "Không thể tải danh sách công ty lúc này"
  );

  const companies = listData?.companies || [];
  const totalCompanies = listData?.total || 0;

  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [addingManual, setAddingManual] = useState(false);

  const { loading: sessionLoading, canMutate } = useAuthSession();
  const isReadOnly = sessionLoading || !canMutate;

  async function runProbe(action: "preview" | "save", overrideUrl?: string) {
    if (isReadOnly) return;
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
        setProbeError(json.error || "Không kiểm tra được trang web này");
        return;
      }
      if (action === "save" && json.saved) {
        setSaveMessage(
          `Đã đưa công ty vào danh sách theo dõi! Ghi nhận ${json.saved.keptSubmitted} việc làm phù hợp (thêm mới: ${json.saved.newJobsInserted}, cập nhật: ${json.saved.updatedJobs}).`
        );
        loadCompanies();
      }
    } catch {
      setProbeError("Mất kết nối khi kiểm tra trang web");
    } finally {
      setProbing(false);
      setSavingProbe(false);
    }
  }

  async function toggleCompanyCrawl(company: CompanyRow) {
    if (isReadOnly) return;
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
      // Bỏ qua lỗi tạm thời
    }
  }

  async function resetCompanyErrors(company: CompanyRow) {
    if (isReadOnly) return;
    try {
      const res = await fetch(`/api/companies/${company.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset_failures: true, crawl_enabled: true }),
      });
      if (res.ok) loadCompanies();
    } catch {
      // Bỏ qua
    }
  }

  async function handleManualAdd(e: FormEvent) {
    e.preventDefault();
    if (isReadOnly || !newName.trim() || !newUrl.trim()) return;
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
      title="Công ty & Kiểm tra trang tuyển dụng"
      subtitle="Dán link trang tuyển dụng của bất kỳ công ty nào để xem họ đang tuyển vị trí gì, rồi lưu lại để hệ thống tự động theo dõi mỗi ngày."
    >
      {/* Kiểm tra nhanh trang tuyển dụng */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FlaskConical className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Kiểm tra nhanh trang tuyển dụng của một công ty
              </h2>
              <p className="text-xs text-slate-500">
                Hệ thống tự nhận biết cách công ty đăng tin, kiểm tra quy tắc cho phép của trang web và lọc sẵn vị trí hợp với bạn.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_URLS.map((sample) => (
              <button
                key={sample.url}
                type="button"
                onClick={() => void runProbe("preview", sample.url)}
                disabled={isReadOnly || probing}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        {!sessionLoading && !canMutate && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              Chế độ Chỉ xem: Công cụ kiểm tra URL trực tiếp và lưu công ty mới yêu cầu{" "}
              <Link href="/login?next=/companies" className="font-semibold text-indigo-600 hover:underline">
                đăng nhập Quản trị
              </Link>
              .
            </span>
          </div>
        )}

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
            disabled={isReadOnly}
            placeholder="Dán đường dẫn trang tuyển dụng (ví dụ: https://homenest.com.vn/tuyen-dung)"
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={isReadOnly || probing || !probeUrl.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {probing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : !sessionLoading && !canMutate ? (
              <Lock className="h-4 w-4" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            <span>{probing ? "Đang kiểm tra..." : "Kiểm tra ngay"}</span>
          </button>

          {probeData && (
            <button
              type="button"
              onClick={() => void runProbe("save")}
              disabled={isReadOnly || savingProbe}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {savingProbe ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>{savingProbe ? "Đang lưu..." : "Lưu & Theo dõi công ty này"}</span>
            </button>
          )}
        </form>

        {probeError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{probeError}</span>
          </div>
        )}

        {saveMessage && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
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
                  <span className="text-xs text-slate-500">
                    ({(probeData.stats.durationMs / 1000).toFixed(1)} giây)
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Trang web: <strong>{probeData.websiteDomain}</strong> · Quy định trang web:{" "}
                  {probeData.robotsFound
                    ? probeData.robotsAllowed
                      ? `Cho phép đọc (nghỉ ${probeData.crawlDelaySeconds} giây giữa mỗi trang)`
                      : "Trang web không cho phép quét tự động"
                    : "Không giới hạn đặc biệt"}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-lg bg-white px-2.5 py-1 border border-slate-200">
                  Tìm thấy: <strong>{probeData.stats.totalExtracted}</strong> vị trí
                </span>
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 border border-emerald-200 text-emerald-700">
                  Hợp tiêu chí của bạn: <strong>{probeData.stats.keptCount}</strong>
                </span>
                <span className="rounded-lg bg-indigo-50 px-2.5 py-1 border border-indigo-200 text-indigo-700">
                  Đăng trong 21 ngày: <strong>{probeData.stats.fresh21dCount}</strong>
                </span>
                <span className="rounded-lg bg-amber-50 px-2.5 py-1 border border-amber-200 text-amber-800">
                  Tin mới chưa lưu: <strong>{probeData.stats.newVsDbCount}</strong>
                </span>
              </div>
            </div>

            {probeData.blockedReason && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{probeData.blockedReason}</span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">
                Đang hiện {visibleProbeJobs.length} / {probeData.jobs.length} vị trí tìm thấy
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showDropped}
                  onChange={(e) => setShowDropped(e.target.checked)}
                />
                <span>Xem cả những tin đã bị lọc bỏ ({probeData.stats.droppedCount})</span>
              </label>
            </div>

            <div className="mt-2 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Tên vị trí</th>
                    <th className="px-3 py-2.5 font-semibold">Địa điểm &amp; Kỹ năng</th>
                    <th className="px-3 py-2.5 font-semibold">Thời gian đăng</th>
                    <th className="px-3 py-2.5 font-semibold">Kết quả đánh giá</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleProbeJobs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-5 text-center text-slate-500">
                        Không có tin nào khớp hoàn toàn tiêu chí hiện tại (Junior · TP.HCM/Remote · đăng trong 21 ngày). Bấm tích ô &ldquo;Xem cả những tin đã bị lọc bỏ&rdquo; ở góc phải để xem toàn bộ danh sách.
                      </td>
                    </tr>
                  ) : (
                    visibleProbeJobs.map((job) => (
                      <tr key={job.dedupe_key} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <a
                            href={job.job_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:text-indigo-600"
                          >
                            <span>{job.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
                          </a>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-slate-700">
                            {formatLocationLabel(job.location_city, job.location_raw)}
                          </div>
                          {job.tech_tags.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {job.tech_tags.slice(0, 5).map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <FreshnessBadge postedAt={job.posted_at} />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col gap-0.5">
                            <span
                              className={`font-medium ${
                                job.kept ? "text-emerald-700" : "text-slate-500"
                              }`}
                            >
                              {job.filter_reason}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {job.already_in_db ? "Đã lưu từ trước" : "Tin mới chưa có trong hệ thống"}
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

      {/* Danh sách công ty đang theo dõi */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Danh sách Doanh nghiệp Đang Theo dõi ({totalCompanies})
            </h2>
            <p className="text-xs text-slate-500">
              Những công ty bật &ldquo;Đang tự động quét&rdquo; sẽ được hệ thống luân phiên kiểm tra tin mới mỗi 30 phút.
            </p>
          </div>

          <form onSubmit={handleManualAdd} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              disabled={isReadOnly}
              placeholder="Tên công ty..."
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-slate-500 focus:outline-none disabled:bg-slate-100"
            />
            <input
              type="text"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              disabled={isReadOnly}
              placeholder="Link trang tuyển dụng..."
              className="w-56 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-slate-500 focus:outline-none disabled:bg-slate-100"
            />
            <button
              type="submit"
              disabled={isReadOnly || addingManual || !newName.trim() || !newUrl.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm nhanh</span>
            </button>
          </form>
        </div>

        {/* Thanh tìm kiếm & lọc */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo tên công ty hoặc tên miền..."
            className="w-64 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-slate-500 focus:outline-none"
          />

          <select
            value={channelFilter}
            onChange={(e) => {
              setChannelFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Tất cả cách lấy tin</option>
            <option value="ats_api">Cổng tuyển dụng chuẩn</option>
            <option value="sitemap_xml">Web công ty (Sitemap)</option>
            <option value="schema_jsonld">Web công ty (Dữ liệu chuẩn)</option>
            <option value="html_ssr">Web công ty (Trang tĩnh)</option>
            <option value="crawl4ai">Web cần trình duyệt sâu</option>
            <option value="board_only">Qua sàn tuyển dụng</option>
            <option value="unknown">Chưa phân loại</option>
          </select>

          <select
            value={crawlFilter}
            onChange={(e) => {
              setCrawlFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Mọi trạng thái theo dõi</option>
            <option value="enabled">Đang bật quét tự động</option>
            <option value="disabled">Đang tạm tắt</option>
            <option value="failing">Đang gặp lỗi kết nối</option>
          </select>

          <button
            type="button"
            onClick={() => loadCompanies()}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
            <span>Tải lại</span>
          </button>
        </div>

        {listError ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            {listError}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3.5 py-3 font-semibold">Doanh nghiệp</th>
                  <th className="px-3.5 py-3 font-semibold">Cách lấy tin</th>
                  <th className="px-3.5 py-3 font-semibold">Việc mới (21 ngày)</th>
                  <th className="px-3.5 py-3 font-semibold">Kiểm tra gần nhất</th>
                  <th className="px-3.5 py-3 font-semibold">Tự động quét</th>
                  <th className="px-3.5 py-3 font-semibold">Thao tác</th>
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
                      Không tìm thấy công ty nào khớp điều kiện lọc.
                    </td>
                  </tr>
                ) : (
                  companies.map((company) => {
                    const targetUrl =
                      company.careers_url ||
                      resolveAtsBoardUrl(
                        company.ats_provider,
                        company.ats_account_slug
                      ) ||
                      company.website_url;

                    return (
                      <tr key={company.id} className="hover:bg-slate-50">
                        <td className="px-3.5 py-3">
                          <div className="font-semibold text-slate-900">{company.name}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            {company.website_domain && <span>{company.website_domain}</span>}
                            {targetUrl && (
                              <a
                                href={targetUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
                              >
                                <span>Mở trang tuyển dụng</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                          {company.last_error && (
                            <div className="mt-1 text-[11px] text-rose-600">
                              Sự cố gần nhất: {company.last_error}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-3">
                          <ChannelBadge channel={company.recruitment_channel} />
                        </td>
                        <td className="px-3.5 py-3">
                          {(() => {
                            const notes = company.profile_notes || {};
                            const rawSeen =
                              typeof notes.raw_jobs_seen === "number"
                                ? notes.raw_jobs_seen
                                : null;
                            const outcome =
                              typeof notes.probe_outcome === "string"
                                ? notes.probe_outcome
                                : null;
                            const notesArr = Array.isArray(notes.notes)
                              ? notes.notes.map(String)
                              : [];
                            const legacyEmptyParser =
                              company.open_jobs_count === 0 &&
                              notesArr.some((n) =>
                                n.includes("Chưa tìm thấy danh sách job con")
                              );

                            if ((company.fresh_jobs_21d ?? 0) > 0 || company.open_jobs_count > 0) {
                              return (
                                <div>
                                  <strong className="text-slate-900">
                                    {company.fresh_jobs_21d ?? 0}
                                  </strong>{" "}
                                  <span className="text-slate-500">
                                    tin mới / {company.open_jobs_count} tổng
                                  </span>
                                  {rawSeen !== null && rawSeen > company.open_jobs_count && (
                                    <div className="text-[11px] text-slate-400">
                                      từ {rawSeen} tin mở gốc
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            if (outcome === "empty_parser" || legacyEmptyParser) {
                              return (
                                <div>
                                  <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                                    Chưa đọc được danh sách
                                  </span>
                                </div>
                              );
                            }

                            if (outcome === "ok_filtered_zero" && rawSeen !== null && rawSeen > 0) {
                              return (
                                <div>
                                  <span className="font-medium text-slate-700">0 phù hợp</span>
                                  <div className="text-[11px] text-slate-400">
                                    Đã quét {rawSeen} tin mở (lệch tiêu chí / cũ)
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div>
                                <strong className="text-slate-500">0</strong>{" "}
                                <span className="text-slate-400">tin mới / 0 tổng</span>
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-3.5 py-3 text-slate-600">
                          <RelativeDateText iso={company.last_crawled_at} />
                        </td>
                        <td className="px-3.5 py-3">
                          <button
                            type="button"
                            onClick={() => void toggleCompanyCrawl(company)}
                            disabled={isReadOnly}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
                              company.crawl_enabled
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-slate-100 text-slate-600"
                            } ${isReadOnly ? "cursor-default" : ""}`}
                          >
                            {company.crawl_enabled ? "Đang bật" : "Đang tắt"}
                          </button>
                        </td>
                        <td className="px-3.5 py-3">
                          {isReadOnly ? (
                            <span className="text-[11px] text-slate-400">Chỉ xem</span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              {targetUrl && (
                                <button
                                  type="button"
                                  onClick={() => void runProbe("preview", targetUrl)}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  Kiểm tra lại
                                </button>
                              )}
                              {company.consecutive_failures > 0 && (
                                <button
                                  type="button"
                                  onClick={() => void resetCompanyErrors(company)}
                                  title="Xóa cảnh báo lỗi và bật quét lại"
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-100"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>Thử lại</span>
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Phân trang */}
        <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
          <span>
            Trang {page} · Tổng cộng {totalCompanies} công ty
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={page * 25 >= totalCompanies}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Trang sau
            </button>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
