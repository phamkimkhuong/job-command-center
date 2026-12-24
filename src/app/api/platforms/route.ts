import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest } from "@/lib/auth";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import { fetchConsolidatedPlatforms } from "@/lib/platform-queries";
import type { PlatformRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await fetchConsolidatedPlatforms();

    return NextResponse.json({ ok: true, platforms: rows });
  } catch (error) {
    return handleApiError("GET /api/platforms", error, "Lỗi tải danh sách nền tảng");
  }
}

export async function PATCH(request: NextRequest) {
  const denied = await authorizeMutationRequest(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      code?: string;
      is_tracked?: boolean;
      notes?: string;
    };

    if (!body.code || typeof body.code !== "string") {
      return NextResponse.json({ ok: false, error: "Thiếu mã platform code" }, { status: 400 });
    }

    const updated = await dbQuery<PlatformRow>(
      `
      UPDATE platforms
      SET
        is_tracked = COALESCE($2, is_tracked),
        notes = COALESCE($3, notes),
        updated_at = NOW()
      WHERE code = $1 OR code = 'ats_' || $1
      RETURNING *
      `,
      [
        body.code.trim(),
        typeof body.is_tracked === "boolean" ? body.is_tracked : null,
        typeof body.notes === "string" ? body.notes : null,
      ]
    );

    if (updated.length === 0) {
      return NextResponse.json({ ok: false, error: "Không tìm thấy nền tảng" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, platform: updated[0] });
  } catch (error) {
    return handleApiError("PATCH /api/platforms", error, "Lỗi cập nhật nền tảng");
  }
}
