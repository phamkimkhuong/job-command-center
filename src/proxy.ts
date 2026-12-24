import { NextResponse, type NextRequest } from "next/server";
import {
  getRequestAccessState,
  isValidCronRequest,
  SESSION_COOKIE_NAME,
} from "./lib/auth";

const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/session",
  "/api/health",
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  if (
    pathname === "/api/poll" &&
    isValidCronRequest(
      request.headers.get("authorization"),
      request.headers.get("x-cron-secret")
    )
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const access = await getRequestAccessState(token);
  const isReadMethod = request.method === "GET" || request.method === "HEAD";

  if (access.canMutate || (access.publicReadOnly && isReadMethod)) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      {
        ok: false,
        readOnly: access.publicReadOnly,
        error: access.publicReadOnly
          ? "Chế độ chỉ xem công khai — hãy đăng nhập Quản trị để thực hiện thao tác này"
          : "Chưa đăng nhập hoặc phiên làm việc hết hạn",
      },
      { status: 401 }
    );
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
