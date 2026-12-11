import { NextResponse, type NextRequest } from "next/server";
import { dbQuery } from "@/lib/db";
import type { PlatformRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await dbQuery<PlatformRow>(`
      SELECT
        p.*,
        COUNT(js.id)::int AS sightings_count,
        COUNT(js.id) FILTER (WHERE js.is_live = TRUE)::int AS live_jobs_count
      FROM platforms p
      LEFT JOIN job_sightings js ON js.platform_code = p.code
      GROUP BY p.code
      ORDER BY p.region ASC, p.platform_group ASC, sightings_count DESC, p.name ASC
    `);

    return NextResponse.json({ ok: true, platforms: rows });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Lỗi tải danh sách nền tảng" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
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
      WHERE code = $1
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
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Lỗi cập nhật nền tảng" },
      { status: 500 }
    );
  }
}
