"use client";

import { useEffect, useState } from "react";
import { CHANNEL_META } from "@/lib/labels";
import type { RecruitmentChannel } from "@/lib/types";

function useClientNowMs(): number | null {
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => setNowMs(Date.now()));
    return () => cancelAnimationFrame(id);
  }, []);
  return nowMs;
}

export function ChannelBadge({ channel }: { channel: RecruitmentChannel | null | undefined }) {
  const key = channel && channel in CHANNEL_META ? channel : "unknown";
  const meta = CHANNEL_META[key];
  return (
    <span
      title={meta.description}
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
    >
      {meta.label}
    </span>
  );
}

export function FreshnessBadge({ postedAt }: { postedAt: string | null }) {
  const nowMs = useClientNowMs();

  if (!postedAt) {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-600">
        Chưa rõ ngày đăng
      </span>
    );
  }

  const parsedTs = Date.parse(postedAt);
  if (nowMs === null || Number.isNaN(parsedTs)) {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-600">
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
      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
        {diffDays === 0 ? "Mới đăng hôm nay" : `Mới ${diffDays} ngày trước`}
      </span>
    );
  }

  if (diffDays <= 7) {
    return (
      <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700">
        Đăng {diffDays} ngày trước
      </span>
    );
  }

  if (diffDays <= 21) {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
        Đăng {diffDays} ngày trước
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs text-rose-700">
      Tin cũ ({diffDays} ngày)
    </span>
  );
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score === null || score === undefined) {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-500">
        Chờ AI đánh giá
      </span>
    );
  }

  if (score >= 7) {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
        {score}/10 · Rất hợp CV
      </span>
    );
  }

  if (score >= 5) {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
        {score}/10 · Khá hợp
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
      {score}/10 · Ít phù hợp
    </span>
  );
}

export function RelativeDateText({ iso }: { iso: string | null }) {
  const nowMs = useClientNowMs();
  if (!iso) return <>Chưa chạy</>;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return <>{iso}</>;
  if (nowMs === null) return <span>{iso.slice(0, 10)}</span>;
  const diffMin = Math.max(0, Math.floor((nowMs - ts) / 60_000));
  if (diffMin < 1) return <>Vừa xong</>;
  if (diffMin < 60) return <>{diffMin} phút trước</>;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return <>{diffHours} giờ trước</>;
  const diffDays = Math.floor(diffHours / 24);
  return <>{diffDays} ngày trước</>;
}
