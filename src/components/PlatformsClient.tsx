"use client";

import { useState } from "react";
import Link from "next/link";
import { Globe2, Loader2, Lock, Play, RefreshCw } from "lucide-react";
import { AppShell } from "./AppShell";
import { useAuthSession } from "./AuthSessionProvider";
import { RelativeDateText } from "./StatusBadges";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import { formatScanMethodLabel } from "@/lib/labels";
import type { CrawlRunRow, PlatformRow } from "@/lib/types";

interface PollCompanyOutcome {
  companyId: number;
  name: string;
  channel: string;
  targetUrl: string | null;
  status: "ok" | "skipped" | "failed";
  jobsFound: number;
  newJobs: number;
  changed: boolean;
  error?: string;
}

interface PlatformsApiResponse {
  ok: boolean;
  platforms?: PlatformRow[];
  error?: string;
}

const POLL_STATUS_LABEL: Record<
  PollCompanyOutcome["status"],
  { text: string; className: string }
> = {
  ok: { text: "Thành công", className: "bg-emerald-50 text-emerald-700" },
  skipped: { text: "Bỏ qua", className: "bg-slate-100 text-slate-600" },
  failed: { text: "Gặp lỗi", className: "bg-rose-50 text-rose-700" },
};

export function PlatformsClient() {
  const {
    data: platformsData,
    loading,
    error,
    reload: loadPlatforms,
    setData: setPlatformsData,
  } = useQueryFetch<PlatformsApiResponse>(
    "/api/platforms",
    "Không thể tải danh sách nguồn việc làm lúc này"
  );

  const platforms = platformsData?.platforms || [];

  const [batchSize, setBatchSize] = useState(10);
  const [channelFilter, setChannelFilter] = useState("all");
  const [runningPoll, setRunningPoll] = useState(false);
  const [lastRun, setLastRun] = useState<CrawlRunRow | null>(null);
  const [runResults, setRunResults] = useState<PollCompanyOutcome[]>([]);
  const [pollError, setPollError] = useState<string | null>(null);

  const { loading: sessionLoading, canMutate } = useAuthSession();
  const isReadOnly = sessionLoading || !canMutate;

  async function togglePlatformTracked(p: PlatformRow) {
    if (isReadOnly) return;
    try {
      const res = await fetch("/api/platforms", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: p.code, is_tracked: !p.is_tracked }),
      });
      const json = (await res.json()) as { ok: boolean; platform?: PlatformRow };
      if (res.ok && json.ok && json.platform) {
        setPlatformsData((prev) =>
          prev
            ? {
                ...prev,
                platforms: (prev.platforms || []).map((item) =>
                  item.code === p.code
                    ? { ...item, is_tracked: json.platform!.is_tracked }
                    : item
                ),
              }
            : prev
        );
      }
    } catch {
      // Bỏ qua lỗi mạng tạm thời
    }
  }

  async function triggerRoundRobin() {
    if (isReadOnly) return;
    setRunningPoll(true);
    setPollError(null);
    try {
      const res = await fetch("/api/poll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchSize, channelFilter }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        run?: CrawlRunRow;
        results?: PollCompanyOutcome[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setPollError(json.error || "Không thể quét cập nhật lúc này");
        return;
      }
      setLastRun(json.run || null);
      setRunResults(json.results || []);
      loadPlatforms();
    } catch {
      setPollError("Mất kết nối khi quét tin mới");
    } finally {
      setRunningPoll(false);
    }
  }

  const domestic = platforms.filter((p) => p.region === "domestic");
  const international = platforms.filter((p) => p.region === "international");

  return (
    <AppShell
      title="Nguồn Việc làm & Quét Tự động"
      subtitle="Quản lý danh sách các sàn tuyển dụng trong nước, quốc tế và chủ động chạy một lượt kiểm tra tin mới từ các công ty."
      actions={
        <button
          type="button"
          onClick={() => loadPlatforms()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>Cập nhật lại</span>
        </button>
      }
    >
      {/* Chạy quét một lượt ngay */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Chạy một lượt quét cập nhật ngay
            </h2>
            <p className="text-xs text-slate-500">
              Hệ thống tự chọn các công ty đã lâu chưa được kiểm tra để rà soát vị trí mới và cập nhật vào danh sách việc làm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={batchSize}
              onChange={(e) => setBatchSize(Number.parseInt(e.target.value, 10))}
              disabled={isReadOnly}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium disabled:bg-slate-100"
            >
              <option value={5}>5 công ty mỗi lượt</option>
              <option value={10}>10 công ty mỗi lượt</option>
              <option value={25}>25 công ty mỗi lượt</option>
              <option value={50}>50 công ty mỗi lượt</option>
            </select>

            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              disabled={isReadOnly}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium disabled:bg-slate-100"
            >
              <option value="all">Tất cả hình thức web &amp; cổng chuẩn</option>
              <option value="ats_api">Chỉ cổng tuyển dụng chuẩn</option>
              <option value="sitemap_xml">Chỉ web công ty (Sitemap)</option>
              <option value="html_ssr">Chỉ web công ty (HTML / Dữ liệu chuẩn)</option>
            </select>

            <button
              type="button"
              onClick={() => void triggerRoundRobin()}
              disabled={isReadOnly || runningPoll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {runningPoll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : !sessionLoading && !canMutate ? (
                <Lock className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>{runningPoll ? "Đang đi quét tin mới..." : "Bắt đầu quét ngay"}</span>
            </button>
          </div>
        </div>

        {!sessionLoading && !canMutate && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              Chế độ Chỉ xem: Kích hoạt quét thủ công và bật/tắt nguồn tin yêu cầu{" "}
              <Link href="/login?next=/platforms" className="font-semibold text-indigo-600 hover:underline">
                đăng nhập Quản trị
              </Link>
              . (Lịch tự động từ n8n vẫn chạy ngầm bình thường.)
            </span>
          </div>
        )}

        {pollError && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {pollError}
          </div>
        )}

        {lastRun && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div className="font-semibold text-slate-800">
              Kết quả vừa quét: Đã kiểm tra {lastRun.companies_checked} công ty · Có thay đổi:{" "}
              {lastRun.companies_changed} · Việc làm phù hợp: {lastRun.jobs_found} ·{" "}
              <span className="text-emerald-700">Tin mới thêm: {lastRun.new_jobs}</span>
              {lastRun.companies_failed > 0 && (
                <span className="text-rose-600"> · Gặp lỗi: {lastRun.companies_failed}</span>
              )}
            </div>

            {runResults.length > 0 && (
              <div className="mt-2.5 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Công ty</th>
                      <th className="px-3 py-2 font-semibold">Trạng thái</th>
                      <th className="px-3 py-2 font-semibold">Kết quả chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {runResults.map((r) => {
                      const badge = POLL_STATUS_LABEL[r.status];
                      return (
                        <tr key={r.companyId}>
                          <td className="px-3 py-2 font-medium text-slate-800">{r.name}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                            >
                              {badge.text}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {r.status === "ok"
                              ? `Giữ lại ${r.jobsFound} tin · Thêm ${r.newJobs} tin mới${
                                  r.changed ? " (có cập nhật mới)" : ""
                                }`
                              : r.error || "Không truy cập được"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {error ? (
        <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          {error}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {[
            { title: "Sàn & Trang web tại Việt Nam", items: domestic },
            { title: "Cổng tuyển dụng & Sàn Quốc tế", items: international },
          ].map((section) => (
            <section
              key={section.title}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
                <Globe2 className="h-4 w-4 text-slate-500" />
                <span>
                  {section.title} ({section.items.length})
                </span>
              </h2>
              <div className="space-y-2.5">
                {section.items.map((p) => (
                  <div
                    key={p.code}
                    className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 text-xs"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{p.name}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          {formatScanMethodLabel(p.scan_method)}
                        </span>
                      </div>
                      {p.notes && <p className="mt-1 text-slate-500">{p.notes}</p>}
                      <div className="mt-1.5 text-[11px] text-slate-500">
                        Đã thu thập: <strong className="text-slate-800">{p.sightings_count ?? 0}</strong> tin · Cập nhật:{" "}
                        <RelativeDateText iso={p.last_scanned_at} />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void togglePlatformTracked(p)}
                      disabled={isReadOnly}
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium border ${
                        p.is_tracked
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-slate-100 text-slate-500"
                      } ${isReadOnly ? "cursor-default" : ""}`}
                    >
                      {p.is_tracked ? "Đang theo dõi" : "Tạm dừng"}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </AppShell>
  );
}
