import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest } from "@/lib/auth";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import { analyzeJobForCandidate } from "@/lib/gemini";
import type { JobEnrichedRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = await authorizeMutationRequest(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      jobId?: number | string;
      saveScoreToDb?: boolean;
      title?: string;
      companyName?: string;
      locationRaw?: string | null;
      techTags?: string[] | null;
      descriptionText?: string | null;
      jobUrl?: string;
    };

    let target: {
      id: number | null;
      title: string;
      companyName: string;
      locationRaw: string | null;
      techTags: string[] | null;
      descriptionText: string | null;
      jobUrl: string;
    } | null = null;

    const parsedJobId =
      body.jobId !== undefined && body.jobId !== null && String(body.jobId).trim() !== ""
        ? Number(body.jobId)
        : Number.NaN;

    if (Number.isInteger(parsedJobId) && parsedJobId > 0) {
      const rows = await dbQuery<JobEnrichedRow>(
        "SELECT * FROM v_jobs_enriched WHERE id = $1 LIMIT 1",
        [parsedJobId]
      );
      const row = rows[0];
      if (!row) {
        return NextResponse.json({ ok: false, error: "Không tìm thấy job trong DB" }, { status: 404 });
      }
      target = {
        id: row.id,
        title: row.title,
        companyName: row.tracked_company_name || row.company_name || "Công ty",
        locationRaw: row.location_raw || row.location_city,
        techTags: row.tech_tags,
        descriptionText: row.description_text,
        jobUrl: row.job_url,
      };
    } else if (body.title) {
      target = {
        id: null,
        title: body.title,
        companyName: body.companyName || "Công ty",
        locationRaw: body.locationRaw || null,
        techTags: body.techTags || null,
        descriptionText: body.descriptionText || null,
        jobUrl: body.jobUrl || "",
      };
    }

    if (!target) {
      return NextResponse.json({ ok: false, error: "Cần jobId hoặc thông tin job" }, { status: 400 });
    }

    const analysis = await analyzeJobForCandidate(target);
    if (!analysis.ok || !analysis.data) {
      return NextResponse.json(
        { ok: false, error: analysis.error || "Gemini phân tích thất bại" },
        { status: 502 }
      );
    }

    if (target.id && body.saveScoreToDb) {
      await dbQuery(
        `
        UPDATE jobs
        SET ai_score = $2, ai_reason = $3, ai_scored_at = NOW(), updated_at = NOW()
        WHERE id = $1
        `,
        [
          target.id,
          Math.min(10, Math.max(0, analysis.data.match_score)),
          `${analysis.data.verdict}: ${analysis.data.summary}`.slice(0, 500),
        ]
      );
    }

    return NextResponse.json({
      ok: true,
      analysis: analysis.data,
    });
  } catch (error) {
    return handleApiError("POST /api/ai/analyze", error, "Lỗi gọi AI Copilot");
  }
}
