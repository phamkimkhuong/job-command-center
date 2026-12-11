"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import {
  Activity,
  AlertTriangle,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  Globe2,
  Play,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { AppShell } from "./AppShell";
import {
  ChannelBadge,
  FreshnessBadge,
  ScoreBadge,
  RelativeDateText,
} from "./StatusBadges";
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
    "Không gọi được API /api/overview"
  );

  const [polling, setPolling] = useState(false);
  const [pollFeedback, setPollFeedback] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatAnswer, setChatAnswer] = useState<{
    text: string;
    modelUsed?: string;
  } | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  async function runQuickBatch() {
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
        setPollFeedback(`Lỗi Round-Robin: ${json.error || "Không rõ"}`);
        return;
      }
      setPollFeedback(
        `Đã quét ${json.run.companies_checked} công ty (đổi mới: ${json.run.companies_changed}, job mới: ${json.run.new_jobs}, lỗi: ${json.run.companies_failed}).`
      );
      loadOverview();
    } catch {
      setPollFeedback("Lỗi mạng khi chạy Round-Robin");
    } finally {
      setPolling(false);
    }
  }

  async function askCopilot(e: FormEvent, preset?: string) {
    e.preventDefault();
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
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.answer) {
        setChatError(json.error || "Gemini không trả lời được");
        return;
      }
      setChatAnswer({ text: json.answer, modelUsed: json.modelUsed });
    } catch {
      setChatError("Lỗi kết nối /api/ai/chat");
    } finally {
      setChatLoading(false);
    }
  }

  const co = data?.companyOverview;
  const jm = data?.jobMetrics;
  const domesticPlatforms = (data?.platforms || []).filter((p) => p.region === "domestic");
  const intlPlatforms = (data?.platforms || []).filter((p) => p.region === "international");

  return (
    <AppShell
      title="Tổng quan Hệ thống Săn Việc IT"
      subtitle="Theo dõi thực tế kho công ty, kênh tuyển dụng (ATS vs Website gốc vs Sàn), độ tươi tin và luồng Round-Robin."
      actions={
        <>
          <button
            type="button"
            onClick={runQuickBatch}
            disabled={polling || !data?.ok}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            <span>{polling ? "Đang quét 10 công ty..." : "Quét Round-Robin (10 cty)"}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </button>
        </>
      }
    >
      {error && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-3">
            <Database className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Chưa kết nối được PostgreSQL (`job_aggregator`)</p>
              <p className="mt-1 text-amber-900">{error}</p>
              <p className="mt-2 text-xs text-amber-800">
                Trên máy cá nhân: tạo file <code className="rounded bg-amber-100 px-1 py-0.5">.env.local</code> từ{" "}
                <code className="rounded bg-amber-100 px-1 py-0.5">.env.example</code> và mở SSH tunnel hoặc deploy lên Coolify để nối trực tiếp container <code className="rounded bg-amber-100 px-1 py-0.5">arufowevkgq892w5lveogkum:5432</code>.
                Tính năng <Link href="/companies" className="font-semibold underline">Live Company Probe</Link> vẫn chạy thử độc lập mà chưa cần DB!
              </p>
            </div>
          </div>
        </div>
      )}

      {pollFeedback && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{pollFeedback}</span>
        </div>
      )}

      {/* 4 Key Reality KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Công ty theo dõi</span>
            <Building2 className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900">
              {co?.total_companies ?? "—"}
            </span>
            <span className="text-xs text-emerald-700 font-medium">
              {co ? `${co.active_crawl_companies} đang bật crawl` : ""}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Đã quét 24h qua: <strong>{co?.crawled_last_24h ?? 0}</strong> · Đang lỗi:{" "}
            <strong className="text-rose-600">{co?.failing_companies ?? 0}</strong>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Kênh thu thập gốc</span>
            <Activity className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-xs">
            <span className="rounded bg-emerald-50 px-2 py-1 text-emerald-700 border border-emerald-200">
              ATS API: {co?.channel_ats_api ?? 0}
            </span>
            <span className="rounded bg-indigo-50 px-2 py-1 text-indigo-700 border border-indigo-200">
              Sitemap: {co?.channel_sitemap_xml ?? 0}
            </span>
            <span className="rounded bg-amber-50 px-2 py-1 text-amber-700 border border-amber-200">
              HTML/Schema: {co?.channel_html_schema ?? 0}
            </span>
            <span className="rounded bg-purple-50 px-2 py-1 text-purple-700 border border-purple-200">
              Crawl4AI: {co?.channel_crawl4ai ?? 0}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Chờ định danh kênh: <strong>{co?.pending_profile ?? 0}</strong> công ty
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Độ tươi job (21 ngày)</span>
            <Clock className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900">
              {jm?.hcm_or_remote_fresh_21d ?? "—"}
            </span>
            <span className="text-xs text-slate-600">kèo HCM / Remote mới</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            0–3d: <strong className="text-emerald-700">{jm?.jobs_0_3d ?? 0}</strong> · 4–7d:{" "}
            <strong>{jm?.jobs_4_7d ?? 0}</strong> · &gt;21d cũ:{" "}
            <strong className="text-rose-600">{jm?.jobs_over_21d ?? 0}</strong>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-semibold uppercase tracking-wide">Lọc AI &amp; Sàn</span>
            <Sparkles className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-emerald-700">
              {jm?.scored_7_plus ?? "—"}
            </span>
            <span className="text-xs text-slate-600">tin đạt &ge; 7/10</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Trong nước: <strong>{domesticPlatforms.length}</strong> sàn/kênh · Quốc tế:{" "}
            <strong>{intlPlatforms.length}</strong> ATS/sàn
          </p>
        </div>
      </div>

      {/* Platforms Matrix + AI Copilot */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Độ phủ Kênh Trong nước &amp; Quốc tế (Sightings thực tế)
              </h2>
              <p className="text-xs text-slate-500">
                Phân tách rạch ròi nguồn Website công ty gốc (1st-Party) với sàn nội địa &amp; ATS quốc tế.
              </p>
            </div>
            <Link
              href="/platforms"
              className="text-xs font-medium text-indigo-600 hover:underline"
            >
              Quản lý nền tảng &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              { title: "Trong nước (Việt Nam)", items: domesticPlatforms },
              { title: "Quốc tế & ATS Public APIs", items: intlPlatforms },
            ].map((group) => (
              <div key={group.title} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <Globe2 className="h-3.5 w-3.5" />
                  <span>{group.title}</span>
                </h3>
                <div className="space-y-1.5">
                  {group.items.length === 0 ? (
                    <p className="text-xs text-slate-400">Chưa có dữ liệu</p>
                  ) : (
                    group.items.map((p) => (
                      <div
                        key={p.code}
                        className="flex items-center justify-between rounded-md bg-white px-2.5 py-1.5 text-xs border border-slate-200/80"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-slate-800">{p.name}</span>
                          <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                            {p.scan_method}
                          </span>
                        </div>
                        <span className="ml-2 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                          {p.sightings_count ?? 0} tin
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* AI Database Copilot */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Trợ lý AI Copilot</h2>
              <p className="text-xs text-slate-500">Hỏi đáp trực tiếp trên dữ liệu thật PostgreSQL</p>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {[
              "Hôm nay có kèo React / Next / Node nào mới ở TP.HCM không?",
              "Tổng hợp kênh tuyển dụng của các công ty đang theo dõi",
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={(e) => void askCopilot(e, preset)}
                disabled={chatLoading}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-left text-[11px] text-slate-700 hover:bg-slate-100"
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
              placeholder="Hỏi AI về job mới, công ty, stack..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={chatLoading || !question.trim()}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          {chatError && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
              {chatError}
            </div>
          )}

          <div className="mt-3 flex-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 min-h-[170px] max-h-[320px] whitespace-pre-wrap">
            {chatLoading
              ? "Đang truy vấn DB và hỏi Gemini..."
              : chatAnswer
                ? `${chatAnswer.text}\n\n— Model: ${chatAnswer.modelUsed || "gemini"}`
                : "Nhập câu hỏi hoặc bấm gợi ý phía trên để Trợ lý AI đọc kho PostgreSQL và tổng hợp giúp bạn."}
          </div>
        </div>
      </div>

      {/* Top Recent Jobs & Run History */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Việc làm nổi bật (&le; 21 ngày)
            </h2>
            <Link href="/jobs" className="text-xs font-medium text-indigo-600 hover:underline">
              Mở toàn bộ danh sách &rarr;
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.topJobs || []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Chưa có job phù hợp trong 21 ngày qua hoặc DB chưa kết nối.
              </p>
            ) : (
              (data?.topJobs || []).map((job) => (
                <div key={job.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={job.job_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-sm text-slate-900 hover:text-indigo-600"
                      >
                        <span>{job.title}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </a>
                      <ScoreBadge score={job.ai_score} />
                      <FreshnessBadge postedAt={job.posted_at} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">
                        {job.tracked_company_name || job.company_name}
                      </span>
                      <span>·</span>
                      <span>{job.location_city || job.location_raw || "unknown"}</span>
                      <ChannelBadge channel={job.company_channel} />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1 shrink-0">
                    {(job.sightings || []).map((s) => (
                      <span
                        key={s.platform_code}
                        className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                      >
                        {s.platform_name}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">Lịch sử quét gần đây</h2>
          <div className="space-y-2.5 text-xs">
            {(data?.recentCrawlRuns || []).slice(0, 4).map((run) => (
              <div key={run.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex items-center justify-between font-medium text-slate-800">
                  <span>{run.run_type}</span>
                  <span className="text-slate-500">
                    <RelativeDateText iso={run.started_at} />
                  </span>
                </div>
                <p className="mt-1 text-slate-600">
                  Quét {run.companies_checked}/{run.batch_size} cty · Đổi: {run.companies_changed} · Job mới:{" "}
                  <strong className="text-emerald-700">{run.new_jobs}</strong>
                  {run.companies_failed > 0 && (
                    <span className="ml-1 text-rose-600">· Lỗi: {run.companies_failed}</span>
                  )}
                </p>
              </div>
            ))}

            {(data?.recentDiscoveryRuns || []).slice(0, 3).map((d) => (
              <div key={d.id} className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-2.5">
                <div className="flex items-center justify-between font-medium text-indigo-950">
                  <span>{d.workflow_name}</span>
                  <span className="text-indigo-700">
                    <RelativeDateText iso={d.started_at} />
                  </span>
                </div>
                <p className="mt-1 text-indigo-900">
                  {d.total_queries} queries · {d.valid_candidates} ứng viên · Lưu {d.upserted_sources} nguồn
                </p>
              </div>
            ))}

            {(data?.recentCrawlRuns?.length || 0) === 0 &&
              (data?.recentDiscoveryRuns?.length || 0) === 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-500">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Chưa có nhật ký crawl nào — bấm &ldquo;Quét Round-Robin&rdquo; ở trên để chạy thử!</span>
                </div>
              )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
