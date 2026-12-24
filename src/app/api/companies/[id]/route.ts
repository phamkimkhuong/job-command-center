import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest } from "@/lib/auth";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import type { CompanyRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeMutationRequest(request);
  if (denied) return denied;

  const { id } = await context.params;
  const companyId = Number.parseInt(id, 10);
  if (!Number.isInteger(companyId) || companyId <= 0) {
    return NextResponse.json({ ok: false, error: "ID công ty không hợp lệ" }, { status: 400 });
  }

  try {
    const body = (await request.json()) as {
      crawl_enabled?: boolean;
      recruitment_channel?: string;
      careers_url?: string;
      crawl_interval_minutes?: number;
      reset_failures?: boolean;
    };

    const rows = await dbQuery<CompanyRow>(
      `
      UPDATE companies
      SET
        crawl_enabled = COALESCE($2, crawl_enabled),
        recruitment_channel = COALESCE($3, recruitment_channel),
        careers_url = COALESCE($4, careers_url),
        crawl_interval_minutes = COALESCE($5, crawl_interval_minutes),
        consecutive_failures = CASE WHEN $6 = TRUE THEN 0 ELSE consecutive_failures END,
        last_error = CASE WHEN $6 = TRUE THEN NULL ELSE last_error END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [
        companyId,
        typeof body.crawl_enabled === "boolean" ? body.crawl_enabled : null,
        typeof body.recruitment_channel === "string" ? body.recruitment_channel : null,
        typeof body.careers_url === "string" ? body.careers_url.trim() : null,
        typeof body.crawl_interval_minutes === "number" ? body.crawl_interval_minutes : null,
        body.reset_failures === true,
      ]
    );

    if (rows.length === 0) {
      return NextResponse.json({ ok: false, error: "Không tìm thấy công ty" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, company: rows[0] });
  } catch (error) {
    return handleApiError("PATCH /api/companies/[id]", error, "Lỗi cập nhật công ty");
  }
}
