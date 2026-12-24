import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest } from "@/lib/auth";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import { answerCopilotQuestion } from "@/lib/gemini";
import type { CompanyOverview, JobEnrichedRow, PlatformRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = await authorizeMutationRequest(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as { question?: string };
    const question = body.question?.trim();

    if (!question) {
      return NextResponse.json({ ok: false, error: "Vui lòng nhập câu hỏi" }, { status: 400 });
    }

    const [overviewRows, platformRows, sampleJobs] = await Promise.all([
      dbQuery<CompanyOverview>("SELECT * FROM v_company_overview LIMIT 1"),
      dbQuery<PlatformRow>(`
        SELECT p.code, p.name, p.region, p.platform_group, COUNT(js.id)::int AS sightings_count
        FROM platforms p
        LEFT JOIN job_sightings js ON js.platform_code = p.code
        GROUP BY p.code
        ORDER BY sightings_count DESC
      `),
      dbQuery<JobEnrichedRow>(`
        SELECT id, title, company_name, tracked_company_name, location_city, ai_score, posted_at, job_url, company_channel
        FROM v_jobs_enriched
        WHERE is_active = TRUE
          AND (posted_at IS NULL OR posted_at >= NOW() - INTERVAL '21 days')
          AND location_city IN ('hcm', 'remote', 'vietnam_other')
        ORDER BY COALESCE(ai_score, 0) DESC, posted_at DESC NULLS LAST, id DESC
        LIMIT 25
      `),
    ]);

    const result = await answerCopilotQuestion({
      question,
      overviewJson: {
        company_overview: overviewRows[0] || {},
        platforms: platformRows,
      },
      sampleJobs: sampleJobs.map((j) => ({
        id: j.id,
        title: j.title,
        company_name: j.tracked_company_name || j.company_name,
        location_city: j.location_city,
        ai_score: j.ai_score,
        posted_at: j.posted_at,
        job_url: j.job_url,
        company_channel: j.company_channel,
      })),
    });

    if (!result.ok || !result.answer) {
      return NextResponse.json(
        { ok: false, error: result.error || "Gemini không trả lời được" },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      answer: result.answer,
      modelUsed: result.modelUsed,
    });
  } catch (error) {
    return handleApiError("POST /api/ai/chat", error, "Lỗi Trợ lý AI");
  }
}
