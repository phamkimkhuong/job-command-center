"use client";

import { useEffect, useState } from "react";
import type { ApplicationStatus, RecruitmentChannel } from "@/lib/types";

function useClientNowMs(): number | null {
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => setNowMs(Date.now()));
    return () => cancelAnimationFrame(id);
  }, []);
  return nowMs;
}

const CHANNEL_STYLES: Record<
  RecruitmentChannel,
  { label: string; className: string }
> = {
  ats_api: {
    label: "ATS API",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  sitemap_xml: {
    label: "Sitemap XML",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  schema_jsonld: {
    label: "Schema JSON-LD",
    className: "bg-sky-50 text-sky-700 border-sky-200",
  },
  html_ssr: {
    label: "HTML SSR",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  crawl4ai: {
    label: "Crawl4AI / SPA",
    className: "bg-purple-50 text-purple-700 border-purple-200",
  },
  board_only: {
    label: "Chỉ đăng Sàn",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
  unknown: {
    label: "Chưa phân loại",
    className: "bg-zinc-100 text-zinc-600 border-zinc-200",
  },
};

export function ChannelBadge({ channel }: { channel: RecruitmentChannel | null | undefined }) {
  const key = channel && channel in CHANNEL_STYLES ? channel : "unknown";
  const meta = CHANNEL_STYLES[key];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

export function FreshnessBadge({ postedAt }: { postedAt: string | null }) {
  const nowMs = useClientNowMs();

  if (!postedAt) {
    return (
      <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600">
        Chưa rõ ngày
      </span>
    );
  }

  const parsedTs = Date.parse(postedAt);
  if (nowMs === null || Number.isNaN(parsedTs)) {
    return (
      <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-600">
        {postedAt.slice(0, 10)}
      </span>
    );
  }

  const diffDays = Math.max(
    0,
    Math.floor((nowMs - parsedTs) / (24 * 60 * 60 * 1000))
  );

  if (diffDays <= 3) {
    return (
      <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
        Mới {diffDays === 0 ? "hôm nay" : `${diffDays} ngày`}
      </span>
    );
  }

  if (diffDays <= 7) {
    return (
      <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">
        {diffDays} ngày trước
      </span>
    );
  }

  if (diffDays <= 21) {
    return (
      <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
        {diffDays} ngày trước
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs text-rose-700">
      Tin cũ ({diffDays}d)
    </span>
  );
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score === null || score === undefined) {
    return (
      <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-500">
        Chưa chấm
      </span>
    );
  }

  if (score >= 7) {
    return (
      <span className="inline-flex items-center rounded-md border border-emerald-300 bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
        {score}/10 · Khớp cao
      </span>
    );
  }

  if (score >= 5) {
    return (
      <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
        {score}/10 · Cân nhắc
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
      {score}/10
    </span>
  );
}

export const APPLICATION_STATUS_OPTIONS: Array<{
  value: ApplicationStatus;
  label: string;
}> = [
  { value: "new", label: "Mới" },
  { value: "saved", label: "Đã lưu" },
  { value: "applied", label: "Đã nộp CV" },
  { value: "interview", label: "Phỏng vấn" },
  { value: "rejected", label: "Từ chối" },
  { value: "ignored", label: "Bỏ qua" },
];

export function RelativeDateText({ iso }: { iso: string | null }) {
  const nowMs = useClientNowMs();
  if (!iso) return <>Chưa chạy</>;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return <>{iso}</>;
  if (nowMs === null) return <span className="font-mono">{iso.slice(0, 10)}</span>;
  const diffMin = Math.max(0, Math.floor((nowMs - ts) / 60_000));
  if (diffMin < 1) return <>Vừa xong</>;
  if (diffMin < 60) return <>{diffMin} phút trước</>;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return <>{diffHours} giờ trước</>;
  const diffDays = Math.floor(diffHours / 24);
  return <>{diffDays} ngày trước</>;
}
