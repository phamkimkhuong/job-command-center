"use client";

import { useState } from "react";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import {
  Bot,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "./AppShell";
import {
  APPLICATION_STATUS_OPTIONS,
  ChannelBadge,
  FreshnessBadge,
  ScoreBadge,
} from "./StatusBadges";
import type { AiAnalysisResult, ApplicationStatus, JobEnrichedRow } from "@/lib/types";

interface JobsApiResponse {
  ok: boolean;
  total: number;
  page: number;
  limit: number;
  jobs: JobEnrichedRow[];
  error?: string;
}

export function JobsClient() {
  const [freshness, setFreshness] = useState("21d");
  const [city, setCity] = useState("hcm_remote");
  const [statusFilter, setStatusFilter] = useState("all");
  const [minScore, setMinScore] = useState("0");
  const [platform, setPlatform] = useState("all");
  const [exclusiveOnly, setExclusiveOnly] = useState(false);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const jobsUrl = `/api/jobs?${new URLSearchParams({
    freshness,
    city,
    status: statusFilter,
    minScore,
    platform,
    exclusiveOnly: String(exclusiveOnly),
    q,
    page: String(page),
    limit: "25",
  }).toString()}`;

  const {
    data: jobsData,
    loading,
    error,
    reload: loadJobs,
    setData: setJobsData,
  } = useQueryFetch<JobsApiResponse>(jobsUrl, "Lỗi kết nối /api/jobs");

  const jobs = jobsData?.jobs || [];
  const total = jobsData?.total || 0;

  // AI JD Copilot Modal
  const [selectedJob, setSelectedJob] = useState<JobEnrichedRow | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AiAnalysisResult | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  async function updateJobStatus(jobId: number, newStatus: ApplicationStatus) {
    try {
      const res = await fetch(`/api/jobs/${jobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ application_status: newStatus }),
      });
      if (res.ok) {
        setJobsData((prev) =>
          prev
            ? {
                ...prev,
                jobs: prev.jobs.map((j) =>
                  j.id === jobId ? { ...j, application_status: newStatus } : j
                ),
              }
            : prev
        );
      }
    } catch {
      // Ignore transient UI error
    }
  }

  async function runAiAnalyze(job: JobEnrichedRow) {
    setSelectedJob(job);
    setAnalysis(null);
    setAnalyzeError(null);
    setAnalyzing(true);
    try {
      const res = await fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: job.id, saveScoreToDb: true }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        analysis?: AiAnalysisResult;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.analysis) {
        setAnalyzeError(json.error || "Gemini phân tích thất bại");
        return;
      }
      setAnalysis(json.analysis);
      setJobsData((prev) =>
        prev
          ? {
              ...prev,
              jobs: prev.jobs.map((j) =>
                j.id === job.id
                  ? {
                      ...j,
                      ai_score: json.analysis!.match_score,
                      ai_reason: `${json.analysis!.verdict}: ${json.analysis!.summary}`,
                    }
                  : j
              ),
            }
          : prev
      );
    } catch {
      setAnalyzeError("Lỗi mạng khi gọi /api/ai/analyze");
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <AppShell
      title="Việc làm & Cross-Platform Sightings CRM"
      subtitle="Theo dõi độ tươi tin tuyển dụng, phát hiện tin công ty tự đăng độc quyền vs đa sàn, chấm điểm CV và quản lý tiến độ ứng tuyển."
      actions={
        <button
          type="button"
          onClick={() => void loadJobs()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      }
    >
      {/* Filters */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm chức danh, công ty, kỹ năng..."
            className="w-60 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />

          <select
            value={freshness}
            onChange={(e) => {
              setFreshness(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="24h">Mới 24 giờ</option>
            <option value="3d">Mới 3 ngày</option>
            <option value="7d">Mới 7 ngày</option>
            <option value="21d">Trong 21 ngày</option>
            <option value="all">Mọi thời gian</option>
          </select>

          <select
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="hcm_remote">HCM + Remote VN</option>
            <option value="hcm">Chỉ TP.HCM</option>
            <option value="remote">Chỉ Remote</option>
            <option value="all">Tất cả khu vực</option>
          </select>

          <select
            value={minScore}
            onChange={(e) => {
              setMinScore(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="0">Mọi điểm AI</option>
            <option value="7">Khớp cao (&ge; 7)</option>
            <option value="5">Tiềm năng (&ge; 5)</option>
          </select>

          <select
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Mọi nguồn / sàn</option>
            <option value="company_web">Website công ty (1st-Party)</option>
            <option value="ats_lever">Lever ATS</option>
            <option value="ats_greenhouse">Greenhouse ATS</option>
            <option value="ats_ashby">Ashby ATS</option>
            <option value="ats_workable">Workable ATS</option>
            <option value="itviec">ITviec</option>
            <option value="topdev">TopDev</option>
            <option value="linkedin">LinkedIn</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">Tất cả trạng thái CV</option>
            {APPLICATION_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer ml-auto">
            <input
              type="checkbox"
              checked={exclusiveOnly}
              onChange={(e) => {
                setExclusiveOnly(e.target.checked);
                setPage(1);
              }}
            />
            <span>Chỉ kèo độc quyền trên web công ty</span>
          </label>
        </div>
      </section>

      {error ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          {error}
        </div>
      ) : (
        <section className="mt-4 space-y-3">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Đang tải dữ liệu việc làm...
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Không có việc làm nào khớp bộ lọc hiện tại.
            </div>
          ) : (
            jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300"
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={job.job_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-base font-semibold text-slate-900 hover:text-indigo-600"
                      >
                        <span>{job.title}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </a>
                      <ScoreBadge score={job.ai_score} />
                      <FreshnessBadge postedAt={job.posted_at} />
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-semibold text-slate-800">
                        {job.tracked_company_name || job.company_name || "Không rõ công ty"}
                      </span>
                      <span>·</span>
                      <span>{job.location_raw || job.location_city || "unknown"}</span>
                      {job.work_mode && job.work_mode !== "unknown" && (
                        <>
                          <span>·</span>
                          <span className="uppercase font-mono text-[11px]">{job.work_mode}</span>
                        </>
                      )}
                      {job.company_channel && <ChannelBadge channel={job.company_channel} />}
                    </div>

                    {job.ai_reason && (
                      <p className="mt-2 text-xs text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                        {job.ai_reason}
                      </p>
                    )}

                    {/* Tech Tags + Multi-Platform Sightings */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {(job.tech_tags || []).map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-700"
                        >
                          {tag}
                        </span>
                      ))}

                      {(job.sightings || []).map((s) => (
                        <a
                          key={s.platform_code}
                          href={s.external_url || job.job_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                            s.platform_code === "company_web"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          <span>Seen: {s.platform_name}</span>
                        </a>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void runAiAnalyze(job)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>AI Copilot phân tích JD</span>
                    </button>

                    <select
                      value={job.application_status}
                      onChange={(e) =>
                        void updateJobStatus(job.id, e.target.value as ApplicationStatus)
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                    >
                      {APPLICATION_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
        <span>
          Trang {page} · Tổng {total} việc làm
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded border border-slate-300 bg-white px-3 py-1 disabled:opacity-40"
          >
            Trước
          </button>
          <button
            type="button"
            disabled={page * 25 >= total}
            onClick={() => setPage((p) => p + 1)}
            className="rounded border border-slate-300 bg-white px-3 py-1 disabled:opacity-40"
          >
            Sau
          </button>
        </div>
      </div>

      {/* AI Copilot Modal */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Bot className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedJob.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedJob.tracked_company_name || selectedJob.company_name} · Phân tích khớp CV Phạm Kim Khương
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4">
              {analyzing && (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-600">
                  <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                  <span>Gemini đang đối chiếu JD với CV của bạn...</span>
                </div>
              )}

              {analyzeError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  {analyzeError}
                </div>
              )}

              {analysis && (
                <div className="space-y-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-4 border border-slate-200">
                    <div>
                      <div className="text-xs uppercase text-slate-500 font-semibold">
                        Kết luận
                      </div>
                      <div className="text-base font-bold text-slate-900">
                        {analysis.verdict}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-2xl font-bold text-emerald-700">
                        {analysis.match_score}/10
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        {analysis.model_used}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-700">{analysis.summary}</p>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold uppercase text-emerald-700">
                      Điểm khớp mạnh trong CV
                    </h4>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                      {analysis.matched_skills.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold uppercase text-amber-700">
                      Khoảng trống / Rủi ro cần lưu ý
                    </h4>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                      {analysis.gaps_or_risks.map((g, idx) => (
                        <li key={idx}>{g}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold uppercase text-indigo-700">
                      Gợi ý chỉnh CV trước khi gửi
                    </h4>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                      {analysis.cv_tailoring_tips.map((t, idx) => (
                        <li key={idx}>{t}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold uppercase text-slate-700">
                      Chủ đề nên chuẩn bị phỏng vấn
                    </h4>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                      {analysis.interview_prep.map((qItem, idx) => (
                        <li key={idx}>{qItem}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
