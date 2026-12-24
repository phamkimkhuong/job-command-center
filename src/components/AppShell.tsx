"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Briefcase,
  Building2,
  Eye,
  Globe2,
  LayoutDashboard,
  LogIn,
  LogOut,
  Radar,
  ShieldCheck,
} from "lucide-react";
import { useAuthSession } from "./AuthSessionProvider";

const NAV_ITEMS = [
  { href: "/", label: "Tổng quan", icon: LayoutDashboard },
  { href: "/companies", label: "Công ty", icon: Building2 },
  { href: "/jobs", label: "Việc làm", icon: Briefcase },
  { href: "/platforms", label: "Nguồn & Quét tin", icon: Globe2 },
];

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    loading: sessionLoading,
    authEnabled,
    publicReadOnly,
    authenticated,
    refreshSession,
  } = useAuthSession();

  const isGuestShowcase = !sessionLoading && publicReadOnly && !authenticated;
  const showLogout = !sessionLoading && (authenticated || (authEnabled && !publicReadOnly));

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    await refreshSession();
    router.push(publicReadOnly ? "/" : "/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs group-hover:bg-slate-800 transition-colors">
              <Radar className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-slate-900">
                  Săn Việc IT
                </span>
                {isGuestShowcase ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                    <Eye className="h-3 w-3" />
                    <span>Xem công khai</span>
                  </span>
                ) : authenticated ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    <ShieldCheck className="h-3 w-3" />
                    <span>Quản trị</span>
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-200">
                    Tự động
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Hồ sơ: Phạm Kim Khương · Junior (&le; 2 năm) · TP.HCM &amp; Làm từ xa
              </p>
            </div>
          </Link>

          <nav className="flex flex-wrap items-center gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}

            {isGuestShowcase ? (
              <Link
                href={`/login?next=${encodeURIComponent(pathname || "/")}`}
                title="Đăng nhập Quản trị để thao tác"
                className="ml-1 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Đăng nhập Quản trị</span>
              </Link>
            ) : (
              showLogout && (
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Đăng xuất tài khoản"
                  className="ml-1 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Đăng xuất</span>
                </button>
              )
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {isGuestShowcase && (
          <div className="mb-5 flex flex-col gap-2 rounded-2xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-sky-950 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2 sm:items-center">
              <Eye className="mt-0.5 h-4 w-4 shrink-0 text-sky-700 sm:mt-0" />
              <span>
                <strong>Chế độ Portfolio Showcase (Chỉ xem):</strong> Khách truy cập có thể xem
                toàn bộ số liệu, công ty đang theo dõi và việc làm đã lọc. Các thao tác quét
                mới, chỉnh sửa dữ liệu và gọi Gemini AI được khóa để bảo vệ hệ thống.
              </span>
            </div>
            <Link
              href={`/login?next=${encodeURIComponent(pathname || "/")}`}
              className="shrink-0 font-semibold text-sky-800 hover:underline"
            >
              Đăng nhập Quản trị &rarr;
            </Link>
          </div>
        )}

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
            {subtitle && (
              <p className="mt-1 max-w-3xl text-sm text-slate-600">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>

        {children}
      </main>
    </div>
  );
}
