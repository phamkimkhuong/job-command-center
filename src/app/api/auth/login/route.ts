import { NextResponse, type NextRequest } from "next/server";
import {
  createSessionToken,
  isAuthProtectionEnabled,
  isPublicReadOnlyMode,
  SESSION_COOKIE_NAME,
  timingSafeStringEqual,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isAuthProtectionEnabled()) {
    if (isPublicReadOnlyMode()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Chế độ Xem công khai đang bật nhưng chưa cấu hình ADMIN_PASSWORD trên server để đăng nhập Quản trị.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: "ADMIN_PASSWORD chưa bật — chế độ dev không cần đăng nhập",
    });
  }

  let body: { password?: string };
  try {
    body = (await request.json()) as { password?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Payload không hợp lệ" }, { status: 400 });
  }

  const expected = process.env.ADMIN_PASSWORD?.trim() || "";
  const provided = typeof body.password === "string" ? body.password : "";

  if (!provided || !timingSafeStringEqual(provided, expected)) {
    return NextResponse.json(
      { ok: false, error: "Mật khẩu quản trị không đúng" },
      { status: 401 }
    );
  }

  const token = await createSessionToken();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const isHttps = forwardedProto
    ? forwardedProto === "https"
    : request.nextUrl.protocol === "https:";

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });

  return response;
}
