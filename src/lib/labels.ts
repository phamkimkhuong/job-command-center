import type { ApplicationStatus, RecruitmentChannel } from "./types";

export const CHANNEL_META: Record<
  RecruitmentChannel,
  { label: string; description: string; badgeClass: string }
> = {
  ats_api: {
    label: "Cổng tuyển dụng chuẩn",
    description: "Lấy tin tự động qua API chính thức của doanh nghiệp",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  sitemap_xml: {
    label: "Web công ty (Sitemap)",
    description: "Đọc tự động từ sơ đồ các trang tuyển dụng trên website",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  schema_jsonld: {
    label: "Web công ty (Dữ liệu chuẩn)",
    description: "Trích xuất từ thẻ tin tuyển dụng chuẩn của Google",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  html_ssr: {
    label: "Web công ty (Trang tĩnh)",
    description: "Đọc trực tiếp danh sách vị trí trên website công ty",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  crawl4ai: {
    label: "Web cần trình duyệt sâu",
    description: "Trang tải dữ liệu động bằng JavaScript",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
  },
  board_only: {
    label: "Qua sàn tuyển dụng",
    description: "Theo dõi tin đăng qua các sàn việc làm lớn",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  unknown: {
    label: "Chưa phân loại kênh",
    description: "Chưa xác định cách lấy tin, hãy bấm Kiểm tra ngay",
    badgeClass: "bg-zinc-100 text-zinc-600 border-zinc-200",
  },
};

const LOCATION_LABELS: Record<string, string> = {
  hcm: "TP. Hồ Chí Minh",
  hanoi: "Hà Nội",
  danang: "Đà Nẵng",
  vietnam_other: "Việt Nam",
  remote: "Làm từ xa (Remote)",
  international_restricted: "Nước ngoài (giới hạn vùng)",
  unknown: "Chưa ghi rõ địa điểm",
  other: "Khu vực khác",
};

export function formatLocationLabel(
  locationCity: string | null | undefined,
  locationRaw?: string | null
): string {
  const raw = locationRaw?.trim();
  const cityKey = locationCity?.trim().toLowerCase() || "";
  if (cityKey && LOCATION_LABELS[cityKey]) {
    if (raw && (cityKey === "other" || cityKey === "international_restricted")) {
      return raw;
    }
    return LOCATION_LABELS[cityKey];
  }
  return raw || "Chưa ghi rõ địa điểm";
}

const WORK_MODE_LABELS: Record<string, string> = {
  remote: "Từ xa (Remote)",
  hybrid: "Linh hoạt (Hybrid)",
  onsite: "Tại văn phòng",
  unknown: "",
};

export function formatWorkModeLabel(workMode: string | null | undefined): string {
  const key = workMode?.trim().toLowerCase() || "";
  return WORK_MODE_LABELS[key] ?? "";
}

const SCAN_METHOD_LABELS: Record<string, string> = {
  ats_api: "Kết nối tự động từ cổng tuyển dụng",
  sitemap_html: "Đọc trực tiếp từ trang web công ty",
  brave_pd: "Tìm tin mới hằng ngày",
  rss_api: "Nhận luồng tin tự động",
  crawl4ai: "Quét sâu trang web động",
  manual: "Cập nhật thủ công",
};

export function formatScanMethodLabel(scanMethod: string | null | undefined): string {
  const key = scanMethod?.trim().toLowerCase() || "";
  return SCAN_METHOD_LABELS[key] || "Theo dõi định kỳ";
}

export function formatRunTypeLabel(runType: string | null | undefined): string {
  if (runType === "round_robin_ui") return "Quét cập nhật tự động theo lượt";
  if (runType === "scheduled") return "Quét tự động theo lịch";
  return runType || "Lượt quét cập nhật";
}

export const APPLICATION_STATUS_OPTIONS: Array<{
  value: ApplicationStatus;
  label: string;
}> = [
  { value: "new", label: "Mới tìm thấy" },
  { value: "saved", label: "Đã lưu lại" },
  { value: "applied", label: "Đã nộp hồ sơ" },
  { value: "interview", label: "Đang phỏng vấn" },
  { value: "rejected", label: "Không đạt" },
  { value: "ignored", label: "Bỏ qua" },
];
