"use client";

import { useState } from "react";
import {
  Bot,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "./AppShell";
import { useAuthSession } from "./AuthSessionProvider";
import { ChannelBadge, FreshnessBadge, ScoreBadge } from "./StatusBadges";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import {
  APPLICATION_STATUS_OPTIONS,
  formatLocationLabel,
  formatWorkModeLabel,
} from "@/lib/labels";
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
  } = useQueryFetch<JobsApiResponse>(jobsUrl, "Không thể tải danh sách việc làm lúc này");

  const jobs = jobsData?.jobs || [];
  const total = jobsData?.total || 0;

  // Cửa sổ AI phân tích JD chi tiết
  const [selectedJob, setSelectedJob] = useState<JobEnrichedRow | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AiAnalysisResult | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const { loading: sessionLoading, canMutate } = useAuthSession();
  const isReadOnly = sessionLoading || !canMutate;

  async function updateJobStatus(jobId: number, newStatus: ApplicationStatus) {
    if (isReadOnly) return;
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
      // Bỏ qua lỗi mạng tạm thời
    }
  }

  async function runAiAnalyze(job: JobEnrichedRow) {
    if (isReadOnly) return;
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
        setAnalyzeError(json.error || "Trợ lý AI không phân tích được tin này");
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
      setAnalyzeError("Mất kết nối khi gọi Trợ lý AI");
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <AppShell
      title="Danh sách Việc làm Phù hợp"
      subtitle="Tổng hợp việc làm mới từ website công ty và các sàn tuyển dụng, kèm đánh giá độ hợp CV và bảng theo dõi tiến độ nộp hồ sơ."
      actions={
        <button
          type="button"
          onClick={() => loadJobs()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>Cập nhật lại</span>
        </button>
      }
    >
      {/* Bộ lọc đơn giản, dễ hiểu */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm chức danh, công ty, kỹ năng (React, Node...)..."
            className="w-64 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
          />

          <select
            value={freshness}
            onChange={(e) => {
              setFreshness(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="24h">Đăng trong 24 giờ qua</option>
            <option value="3d">Đăng trong 3 ngày qua</option>
            <option value="7d">Đăng trong 7 ngày qua</option>
            <option value="21d">Đăng trong 21 ngày qua</option>
            <option value="all">Tất cả thời gian</option>
          </select>

          <select
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="hcm_remote">TP.HCM &amp; Làm từ xa</option>
            <option value="hcm">Chỉ TP. Hồ Chí Minh</option>
            <option value="remote">Chỉ làm từ xa (Remote)</option>
            <option value="all">Mọi khu vực</option>
          </select>

          <select
            value={minScore}
            onChange={(e) => {
              setMinScore(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="0">Mọi mức độ phù hợp</option>
            <option value="7">Rất hợp CV (từ 7/10 điểm)</option>
            <option value="5">Khá hợp (từ 5/10 điểm)</option>
          </select>

          <select
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="all">Tất cả nguồn tin</option>
            <option value="company_web">Website công ty (trực tiếp)</option>
            <option value="lever">Lever</option>
            <option value="greenhouse">Greenhouse</option>
            <option value="ashby">Ashby</option>
            <option value="workable">Workable</option>
            <option value="smartrecruiters">SmartRecruiters</option>
            <option value="recruitee">Recruitee</option>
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
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="all">Mọi trạng thái nộp hồ sơ</option>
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
            <span>Chỉ xem tin độc quyền trên web công ty</span>
          </label>
        </div>
      </section>

      {error ? (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          {error}
        </div>
      ) : (
        <section className="mt-4 space-y-3">
          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Đang tải danh sách việc làm...
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Chưa có việc làm nào phù hợp với bộ lọc bạn vừa chọn. Thử mở rộng thời gian hoặc bỏ bớt điều kiện lọc.
            </div>
          ) : (
            jobs.map((job) => {
              const workModeLabel = formatWorkModeLabel(job.work_mode);
              const isExclusiveWeb =
                (job.sightings || []).length === 1 &&
                job.sightings[0]?.platform_code === "company_web";

              return (
                <div
                  key={job.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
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
                        {isExclusiveWeb && (
                          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            Chỉ có trên web công ty
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">
                          {job.tracked_company_name || job.company_name || "Công ty đang cập nhật"}
                        </span>
                        <span>·</span>
                        <span>{formatLocationLabel(job.location_city, job.location_raw)}</span>
                        {workModeLabel && (
                          <>
                            <span>·</span>
                            <span>{workModeLabel}</span>
                          </>
                        )}
                        {job.company_channel && <ChannelBadge channel={job.company_channel} />}
                      </div>

                      {job.ai_reason && (
                        <p className="mt-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                          <strong>Nhận xét nhanh:</strong> {job.ai_reason}
                        </p>
                      )}

                      {/* Kỹ năng + Nơi tìm thấy tin này */}
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {(job.tech_tags || []).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-lg bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700"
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
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                              s.platform_code === "company_web"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            <span>Đăng trên: {s.platform_name}</span>
                          </a>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void runAiAnalyze(job)}
                        disabled={isReadOnly}
                        title={
                          !sessionLoading && !canMutate
                            ? "Đăng nhập Quản trị để phân tích chuyên sâu bằng Gemini AI"
                            : undefined
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        {!sessionLoading && !canMutate ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        <span>AI phân tích theo CV</span>
                      </button>

                      {isReadOnly ? (
                        <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
                          {APPLICATION_STATUS_OPTIONS.find(
                            (opt) => opt.value === job.application_status
                          )?.label || job.application_status}
                        </span>
                      ) : (
                        <select
                          value={job.application_status}
                          onChange={(e) =>
                            void updateJobStatus(job.id, e.target.value as ApplicationStatus)
                          }
                          aria-label="Trạng thái ứng tuyển"
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                        >
                          {APPLICATION_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
        <span>
          Trang {page} · Tổng cộng {total} việc làm
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-40"
          >
            Trang trước
          </button>
          <button
            type="button"
            disabled={page * 25 >= total}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-40"
          >
            Trang sau
          </button>
        </div>
      </div>

      {/* Cửa sổ AI phân tích chi tiết công việc theo CV */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Bot className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedJob.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedJob.tracked_company_name || selectedJob.company_name} · Đánh giá mức độ phù hợp với CV của bạn
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                aria-label="Đóng cửa sổ"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4">
              {analyzing && (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-600">
                  <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                  <span>AI đang đọc mô tả công việc và đối chiếu với CV của bạn...</span>
                </div>
              )}

              {analyzeError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  {analyzeError}
                </div>
              )}

              {analysis && (
                <div className="space-y-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-4 border border-slate-200">
                    <div>
                      <div className="text-xs text-slate-500 font-semibold">
                        Đánh giá chung
                      </div>
                      <div className="text-base font-bold text-slate-900">
                        {analysis.verdict}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-bold text-emerald-700">
                        {analysis.match_score}/10 điểm
                      </div>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-700">{analysis.summary}</p>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold text-emerald-700">
                      Kỹ năng bạn đã đáp ứng tốt
                    </h4>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                      {analysis.matched_skills.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold text-amber-700">
                      Điểm còn thiếu hoặc cần lưu ý
                    </h4>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                      {analysis.gaps_or_risks.map((g, idx) => (
                        <li key={idx}>{g}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold text-indigo-700">
                      Gợi ý điều chỉnh CV trước khi ứng tuyển
                    </h4>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700">
                      {analysis.cv_tailoring_tips.map((t, idx) => (
                        <li key={idx}>{t}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-xs font-semibold text-slate-800">
                      Câu hỏi &amp; chủ đề nên ôn khi phỏng vấn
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
