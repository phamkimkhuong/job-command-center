"use client";

import { useState } from "react";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import { Globe2, Loader2, Play, RefreshCw } from "lucide-react";
import { AppShell } from "./AppShell";
import { RelativeDateText } from "./StatusBadges";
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

export function PlatformsClient() {
  const {
    data: platformsData,
    loading,
    error,
    reload: loadPlatforms,
    setData: setPlatformsData,
  } = useQueryFetch<PlatformsApiResponse>(
    "/api/platforms",
    "Lỗi kết nối /api/platforms"
  );

  const platforms = platformsData?.platforms || [];

  const [batchSize, setBatchSize] = useState(10);
  const [channelFilter, setChannelFilter] = useState("all");
  const [runningPoll, setRunningPoll] = useState(false);
  const [lastRun, setLastRun] = useState<CrawlRunRow | null>(null);
  const [runResults, setRunResults] = useState<PollCompanyOutcome[]>([]);
  const [pollError, setPollError] = useState<string | null>(null);

  async function togglePlatformTracked(p: PlatformRow) {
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
      // Ignore transient UI error
    }
  }

  async function triggerRoundRobin() {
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
        setPollError(json.error || "Chạy Round-Robin thất bại");
        return;
      }
      setLastRun(json.run || null);
      setRunResults(json.results || []);
      loadPlatforms();
    } catch {
      setPollError("Lỗi mạng khi gọi /api/poll");
    } finally {
      setRunningPoll(false);
    }
  }

  const domestic = platforms.filter((p) => p.region === "domestic");
  const international = platforms.filter((p) => p.region === "international");

  return (
    <AppShell
      title="Nền tảng Tuyển dụng & Điều phối Round-Robin"
      subtitle="Quản lý danh mục sàn trong nước / quốc tế / ATS và chạy thử từng đợt Round-Robin (tối đa 50 công ty mỗi lượt)."
      actions={
        <button
          type="button"
          onClick={() => void loadPlatforms()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>Làm mới</span>
        </button>
      }
    >
      {/* Round-Robin Controller */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Chạy Round-Robin Batch Crawler
            </h2>
            <p className="text-xs text-slate-500">
              Chọn N công ty đến lượt lâu nhất (<code className="font-mono">last_crawled_at ASC NULLS FIRST</code>), kiểm tra thay đổi hash và cập nhật job mới + sightings.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={batchSize}
              onChange={(e) => setBatchSize(Number.parseInt(e.target.value, 10))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium"
            >
              <option value={5}>5 công ty / lượt</option>
              <option value={10}>10 công ty / lượt</option>
              <option value={25}>25 công ty / lượt</option>
              <option value={50}>50 công ty / lượt</option>
            </select>

            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium"
            >
              <option value="all">Tất cả kênh (ATS + Web Sitemap/HTML)</option>
              <option value="ats_api">Chỉ kênh ATS API</option>
              <option value="sitemap_xml">Chỉ kênh Sitemap XML</option>
              <option value="html_ssr">Chỉ HTML SSR / JSON-LD</option>
            </select>

            <button
              type="button"
              onClick={() => void triggerRoundRobin()}
              disabled={runningPoll}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {runningPoll ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>{runningPoll ? "Đang chạy batch..." : "Chạy lượt ngay"}</span>
            </button>
          </div>
        </div>

        {pollError && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {pollError}
          </div>
        )}

        {lastRun && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="font-semibold text-slate-800">
              Kết quả Run #{lastRun.id}: Đã kiểm tra {lastRun.companies_checked} công ty · Đổi mới:{" "}
              {lastRun.companies_changed} · Job giữ lại: {lastRun.jobs_found} ·{" "}
              <span className="text-emerald-700">Job mới thêm: {lastRun.new_jobs}</span> · Lỗi:{" "}
              <span className="text-rose-600">{lastRun.companies_failed}</span>
            </div>

            {runResults.length > 0 && (
              <div className="mt-2 max-h-60 overflow-y-auto rounded border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-600">
                    <tr>
                      <th className="px-2.5 py-1.5">Công ty</th>
                      <th className="px-2.5 py-1.5">Kênh</th>
                      <th className="px-2.5 py-1.5">Trạng thái</th>
                      <th className="px-2.5 py-1.5">Số liệu / Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {runResults.map((r) => (
                      <tr key={r.companyId}>
                        <td className="px-2.5 py-1.5 font-medium text-slate-800">{r.name}</td>
                        <td className="px-2.5 py-1.5 font-mono">{r.channel}</td>
                        <td className="px-2.5 py-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                              r.status === "ok"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-600">
                          {r.status === "ok"
                            ? `${r.jobsFound} giữ, ${r.newJobs} mới${r.changed ? " (có cập nhật)" : ""}`
                            : r.error || "Lỗi"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {error ? (
        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          {error}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {[
            { title: "Kênh & Sàn Trong nước (Việt Nam)", items: domestic },
            { title: "Nền tảng Quốc tế & ATS Public APIs", items: international },
          ].map((section) => (
            <section
              key={section.title}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
                <Globe2 className="h-4 w-4 text-slate-500" />
                <span>
                  {section.title} ({section.items.length})
                </span>
              </h2>
              <div className="space-y-2">
                {section.items.map((p) => (
                  <div
                    key={p.code}
                    className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{p.name}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {p.scan_method}
                        </span>
                      </div>
                      {p.notes && <p className="mt-1 text-slate-500">{p.notes}</p>}
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        Sightings: <strong>{p.sightings_count ?? 0}</strong> · Quét cuối:{" "}
                        <RelativeDateText iso={p.last_scanned_at} />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void togglePlatformTracked(p)}
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium border ${
                        p.is_tracked
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-slate-100 text-slate-500"
                      }`}
                    >
                      {p.is_tracked ? "Đang theo dõi" : "Tạm tắt"}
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
