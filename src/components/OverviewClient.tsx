"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  Globe2,
  Lock,
  Play,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { AppShell } from "./AppShell";
import { useAuthSession } from "./AuthSessionProvider";
import {
  ChannelBadge,
  FreshnessBadge,
  RelativeDateText,
  ScoreBadge,
} from "./StatusBadges";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import {
  formatLocationLabel,
  formatRunTypeLabel,
  formatScanMethodLabel,
} from "@/lib/labels";
import type {
  CompanyOverview,
  CrawlRunRow,
  DiscoveryRunRow,
  JobEnrichedRow,
  PlatformRow,
} from "@/lib/types";

interface OverviewResponse {
  ok: boolean;
  configured?: boolean;
  error?: string;
  companyOverview: CompanyOverview | null;
  jobMetrics: {
    total_jobs: string;
    jobs_0_3d: string;
    jobs_4_7d: string;
    jobs_8_21d: string;
    jobs_over_21d: string;
    jobs_unknown_date: string;
    scored_7_plus: string;
    unscored_jobs: string;
    hcm_or_remote_fresh_21d: string;
  } | null;
  platforms: PlatformRow[];
  recentCrawlRuns: CrawlRunRow[];
  recentDiscoveryRuns: DiscoveryRunRow[];
  topJobs: JobEnrichedRow[];
}

export function OverviewClient() {
  const {
    data,
    loading,
    error,
    reload: loadOverview,
  } = useQueryFetch<OverviewResponse>(
    "/api/overview",
    "Chưa thể tải dữ liệu tổng quan lúc này"
  );

  const [sourceTab, setSourceTab] = useState<"domestic" | "international">("domestic");
  const [polling, setPolling] = useState(false);
  const [pollFeedback, setPollFeedback] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatAnswer, setChatAnswer] = useState<{
    text: string;
  } | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  const { loading: sessionLoading, canMutate } = useAuthSession();
  const isReadOnly = sessionLoading || !canMutate;

  async function runQuickBatch() {
    if (isReadOnly) return;
    setPolling(true);
    setPollFeedback(null);
    try {
      const res = await fetch("/api/poll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchSize: 10, channelFilter: "all" }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        run?: CrawlRunRow;
      };
      if (!res.ok || !json.ok || !json.run) {
        setPollFeedback(`Không quét được: ${json.error || "Có lỗi xảy ra"}`);
        return;
      }
      setPollFeedback(
        `Đã kiểm tra xong ${json.run.companies_checked} công ty · Tìm thấy ${json.run.new_jobs} việc làm mới${
          json.run.companies_failed > 0
            ? ` (${json.run.companies_failed} công ty không truy cập được)`
            : ""
        }.`
      );
      loadOverview();
    } catch {
      setPollFeedback("Mất kết nối mạng khi quét cập nhật tin mới");
    } finally {
      setPolling(false);
    }
  }

  async function askCopilot(e: FormEvent, preset?: string) {
    e.preventDefault();
    if (isReadOnly) return;
    const prompt = (preset || question).trim();
    if (!prompt) return;
    if (preset) setQuestion(preset);

    setChatLoading(true);
    setChatError(null);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: prompt }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        answer?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.answer) {
        setChatError(json.error || "Trợ lý AI hiện chưa phản hồi được");
        return;
      }
      setChatAnswer({ text: json.answer });
    } catch {
      setChatError("Không kết nối được tới Trợ lý AI");
    } finally {
      setChatLoading(false);
    }
  }

  const co = data?.companyOverview;
  const jm = data?.jobMetrics;
  const domesticPlatforms = (data?.platforms || []).filter((p) => p.region === "domestic");
  const intlPlatforms = (data?.platforms || []).filter((p) => p.region === "international");
  const activePlatforms = sourceTab === "domestic" ? domesticPlatforms : intlPlatforms;

  const companyWebCount =
    Number(co?.channel_sitemap_xml ?? 0) +
    Number(co?.channel_html_schema ?? 0) +
    Number(co?.channel_crawl4ai ?? 0);

  return (
    <AppShell
      title="Tổng quan Tìm việc"
      subtitle="Theo dõi số công ty đang cập nhật tự động, lượng tin tuyển dụng mới và mức độ phù hợp với hồ sơ của bạn."
      actions={
        <>
          <button
            type="button"
            onClick={runQuickBatch}
            disabled={isReadOnly || polling || !data?.ok}
            title={
              !sessionLoading && !canMutate
                ? "Cần đăng nhập Quản trị để kích hoạt quét mới"
                : undefined
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-50"
          >
            {!sessionLoading && !canMutate ? (
              <Lock className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            <span>{polling ? "Đang tìm tin mới..." : "Quét tìm tin mới (10 công ty)"}</span>
          </button>
          <button
            type="button"
            onClick={() => loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>Cập nhật lại</span>
          </button>
        </>
      }
    >
      {/* Hướng dẫn 3 bước cho người mới */}
      <div className="mb-6 grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600 sm:grid-cols-3">
        <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
            1
          </span>
          <span>Tự động theo dõi trang tuyển dụng công ty &amp; sàn việc làm</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
            2
          </span>
          <span>Lọc tin mới (&le; 21 ngày) đúng TP.HCM hoặc làm từ xa</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
            3
          </span>
          <span>AI đối chiếu với CV của bạn &amp; báo kèo ngon về Telegram</span>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-3">
            <Database className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Chưa kết nối được cơ sở dữ liệu</p>
              <p className="mt-1 text-amber-900">{error}</p>
            </div>
          </div>
        </div>
      )}

      {pollFeedback && (
        <div className="mb-6 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{pollFeedback}</span>
        </div>
      )}

      {/* 4 Thẻ thống kê dễ hiểu */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/companies"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold text-slate-500">Công ty đang theo dõi</span>
            <Building2 className="h-4 w-4 text-slate-400 group-hover:text-slate-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              {co?.total_companies ?? "—"}
            </span>
            <span className="text-xs font-medium text-emerald-700">
              {co ? `${co.active_crawl_companies} tự động quét` : ""}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Đã kiểm tra 24h qua: <strong className="text-slate-800">{co?.crawled_last_24h ?? 0}</strong> công ty
            {Number(co?.failing_companies ?? 0) > 0 && (
              <span className="text-rose-600"> · {co?.failing_companies} cần xem lại</span>
            )}
          </p>
        </Link>

        <Link
          href="/jobs"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold text-slate-500">Việc làm mới (21 ngày)</span>
            <Clock className="h-4 w-4 text-slate-400 group-hover:text-slate-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              {jm?.hcm_or_remote_fresh_21d ?? "—"}
            </span>
            <span className="text-xs text-slate-600">tại TP.HCM &amp; Remote</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Mới 3 ngày: <strong className="text-emerald-700">{jm?.jobs_0_3d ?? 0}</strong> · Trong tuần:{" "}
            <strong className="text-slate-800">{jm?.jobs_4_7d ?? 0}</strong>
          </p>
        </Link>

        <Link
          href="/jobs"
          className="group rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-xs transition hover:border-emerald-300"
        >
          <div className="flex items-center justify-between text-emerald-800">
            <span className="text-xs font-semibold">Việc làm rất hợp CV</span>
            <Sparkles className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-emerald-700">
              {jm?.scored_7_plus ?? "—"}
            </span>
            <span className="text-xs text-emerald-800">tin đạt từ 7/10 điểm</span>
          </div>
          <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 group-hover:underline">
            <span>Xem danh sách gợi ý</span>
            <ArrowRight className="h-3 w-3" />
          </p>
        </Link>

        <Link
          href="/platforms"
          className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold text-slate-500">Cách lấy tin từ công ty</span>
            <Briefcase className="h-4 w-4 text-slate-400 group-hover:text-slate-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold tracking-tight text-slate-900">
              {domesticPlatforms.length + intlPlatforms.length || "—"}
            </span>
            <span className="text-xs text-slate-600">nguồn việc đang theo dõi</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Cổng chuẩn: <strong className="text-slate-800">{co?.channel_ats_api ?? 0}</strong> · Web riêng:{" "}
            <strong className="text-slate-800">{companyWebCount}</strong>
          </p>
        </Link>
      </div>

      {/* Nguồn tin theo Tab cân đối + Trợ lý AI */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Các nguồn tin tuyển dụng đang thu thập
              </h2>
              <p className="text-xs text-slate-500">
                Số lượng vị trí thu thập được từ sàn việc làm trong nước, website công ty và cổng quốc tế.
              </p>
            </div>
            <Link
              href="/platforms"
              className="shrink-0 text-xs font-medium text-indigo-600 hover:underline"
            >
              Quản lý nguồn &rarr;
            </Link>
          </div>

          {/* Tabs cân đối độ cao */}
          <div className="mb-4 inline-flex rounded-xl bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setSourceTab("domestic")}
              className={`rounded-lg px-3 py-1.5 transition ${
                sourceTab === "domestic"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Tại Việt Nam ({domesticPlatforms.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("international")}
              className={`rounded-lg px-3 py-1.5 transition ${
                sourceTab === "international"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Quốc tế &amp; Cổng công ty ({intlPlatforms.length})
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {activePlatforms.length === 0 ? (
              <p className="col-span-2 py-8 text-center text-xs text-slate-400">
                Chưa có dữ liệu nguồn việc
              </p>
            ) : (
              activePlatforms.map((p) => (
                <div
                  key={p.code}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-800 truncate">
                      <Globe2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{p.name}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                      {formatScanMethodLabel(p.scan_method)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      (p.sightings_count ?? 0) > 0
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-white text-slate-500 border border-slate-200"
                    }`}
                  >
                    {p.sightings_count ?? 0} tin
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Trợ lý AI Tìm việc */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Trợ lý AI Tìm việc</h2>
              <p className="text-xs text-slate-500">
                Hỏi đáp nhanh về tin tuyển dụng mới và công ty phù hợp với bạn
              </p>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {[
              "Hôm nay có việc React / Next.js / Node.js nào mới ở TP.HCM không?",
              "Tổng hợp các công ty đang tuyển phù hợp với CV của tôi",
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={(e) => void askCopilot(e, preset)}
                disabled={isReadOnly || chatLoading}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {preset}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => void askCopilot(e)} className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={isReadOnly}
              placeholder={
                !sessionLoading && !canMutate
                  ? "Đăng nhập Quản trị để chat trực tiếp với Trợ lý AI"
                  : "Ví dụ: Có việc React Native nào mới đăng tuần này không?"
              }
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
            />
            <button
              type="submit"
              disabled={isReadOnly || chatLoading || !question.trim()}
              aria-label="Gửi câu hỏi"
              className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          {!sessionLoading && !canMutate && (
            <div className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>
                Tính năng hỏi đáp AI trực tiếp yêu cầu{" "}
                <Link href="/login?next=/" className="font-semibold text-indigo-600 hover:underline">
                  đăng nhập Quản trị
                </Link>{" "}
                để bảo vệ hạn mức API.
              </span>
            </div>
          )}

          {chatError && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
              {chatError}
            </div>
          )}

          <div className="mt-3 flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700 min-h-[190px] max-h-[340px] whitespace-pre-wrap">
            {chatLoading
              ? "Trợ lý AI đang tổng hợp thông tin việc làm mới nhất cho bạn..."
              : chatAnswer
                ? chatAnswer.text
                : "Hãy gõ câu hỏi hoặc bấm một gợi ý ở trên để AI lọc nhanh việc làm mới, kiểm tra kỹ năng đang được tuyển nhiều và gợi ý cơ hội phù hợp."}
          </div>
        </div>
      </div>

      {/* Việc làm nổi bật + Nhật ký quét */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Việc làm mới đáng chú ý
              </h2>
              <p className="text-xs text-slate-500">
                Ưu tiên các tin đăng trong 21 ngày gần nhất có điểm phù hợp cao nhất.
              </p>
            </div>
            <Link href="/jobs" className="text-xs font-medium text-indigo-600 hover:underline">
              Xem tất cả việc làm &rarr;
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.topJobs || []).length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Chưa có việc làm phù hợp trong 21 ngày qua.
              </p>
            ) : (
              (data?.topJobs || []).map((job) => (
                <div
                  key={job.id}
                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={job.job_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-sm text-slate-900 hover:text-indigo-600"
                      >
                        <span>{job.title}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </a>
                      <ScoreBadge score={job.ai_score} />
                      <FreshnessBadge postedAt={job.posted_at} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-800">
                        {job.tracked_company_name || job.company_name || "Công ty đang cập nhật"}
                      </span>
                      <span>·</span>
                      <span>{formatLocationLabel(job.location_city, job.location_raw)}</span>
                      {job.company_channel && <ChannelBadge channel={job.company_channel} />}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    {(job.sightings || []).map((s) => (
                      <span
                        key={s.platform_code}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-700"
                      >
                        Có trên: {s.platform_name}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-1 text-base font-semibold text-slate-900">
            Hoạt động cập nhật gần đây
          </h2>
          <p className="mb-3 text-xs text-slate-500">
            Lịch sử hệ thống tự động đi kiểm tra công ty và sàn việc làm.
          </p>
          <div className="space-y-2.5 text-xs">
            {(data?.recentCrawlRuns || []).slice(0, 5).map((run) => (
              <div key={run.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between font-medium text-slate-800">
                  <span>{formatRunTypeLabel(run.run_type)}</span>
                  <span className="text-slate-500">
                    <RelativeDateText iso={run.started_at} />
                  </span>
                </div>
                <p className="mt-1 text-slate-600">
                  Đã kiểm tra <strong>{run.companies_checked}</strong> công ty · Thêm{" "}
                  <strong className="text-emerald-700">{run.new_jobs} tin mới</strong>
                  {run.companies_failed > 0 && (
                    <span className="text-rose-600"> · {run.companies_failed} lỗi</span>
                  )}
                </p>
              </div>
            ))}

            {(data?.recentDiscoveryRuns || []).slice(0, 2).map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3"
              >
                <div className="flex items-center justify-between font-medium text-indigo-950">
                  <span>Tìm kiếm nguồn công ty mới</span>
                  <span className="text-indigo-700">
                    <RelativeDateText iso={d.started_at} />
                  </span>
                </div>
                <p className="mt-1 text-indigo-900">
                  Tìm thấy {d.valid_candidates} trang phù hợp · Đã lưu {d.upserted_sources} nguồn
                </p>
              </div>
            ))}

            {(data?.recentCrawlRuns?.length || 0) === 0 &&
              (data?.recentDiscoveryRuns?.length || 0) === 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-slate-500">
                  Chưa có lượt cập nhật tự động nào. Bạn có thể bấm nút xanh{" "}
                  <strong>&ldquo;Quét tìm tin mới&rdquo;</strong> ở góc trên để thử ngay!
                </div>
              )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
