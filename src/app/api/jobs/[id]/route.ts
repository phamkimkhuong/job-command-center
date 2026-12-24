import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest } from "@/lib/auth";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import type { ApplicationStatus, JobEnrichedRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const ALLOWED_STATUSES = new Set<ApplicationStatus>([
  "new",
  "saved",
  "applied",
  "interview",
  "rejected",
  "ignored",
]);

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeMutationRequest(request);
  if (denied) return denied;

  const { id } = await context.params;
  const jobId = Number.parseInt(id, 10);
  if (!Number.isInteger(jobId) || jobId <= 0) {
    return NextResponse.json({ ok: false, error: "ID job không hợp lệ" }, { status: 400 });
  }

  try {
    const body = (await request.json()) as {
      application_status?: ApplicationStatus;
      ai_score?: number;
      ai_reason?: string;
    };

    if (body.application_status && !ALLOWED_STATUSES.has(body.application_status)) {
      return NextResponse.json({ ok: false, error: "Trạng thái ứng tuyển không hợp lệ" }, { status: 400 });
    }

    const updated = await dbQuery<{ id: number }>(
      `
      UPDATE jobs
      SET
        application_status = COALESCE($2, application_status),
        ai_score = COALESCE($3, ai_score),
        ai_reason = COALESCE($4, ai_reason),
        ai_scored_at = CASE WHEN $3 IS NOT NULL THEN NOW() ELSE ai_scored_at END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING id
      `,
      [
        jobId,
        body.application_status || null,
        typeof body.ai_score === "number" ? Math.min(10, Math.max(0, Math.round(body.ai_score))) : null,
        typeof body.ai_reason === "string" ? body.ai_reason.slice(0, 500) : null,
      ]
    );

    if (updated.length === 0) {
      return NextResponse.json({ ok: false, error: "Không tìm thấy việc làm" }, { status: 404 });
    }

    const enriched = await dbQuery<JobEnrichedRow>(
      "SELECT * FROM v_jobs_enriched WHERE id = $1 LIMIT 1",
      [jobId]
    );

    return NextResponse.json({ ok: true, job: enriched[0] || null });
  } catch (error) {
    return handleApiError("PATCH /api/jobs/[id]", error, "Lỗi cập nhật việc làm");
  }
}
