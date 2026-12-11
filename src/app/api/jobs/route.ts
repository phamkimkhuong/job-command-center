import { NextResponse, type NextRequest } from "next/server";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import type { JobEnrichedRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const freshness = params.get("freshness")?.trim() || "21d";
    const city = params.get("city")?.trim() || "all";
    const status = params.get("status")?.trim() || "all";
    const platform = params.get("platform")?.trim() || "all";
    const minScore = Number.parseInt(params.get("minScore") || "0", 10) || 0;
    const exclusiveOnly = params.get("exclusiveOnly") === "true";
    const q = params.get("q")?.trim() || "";
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(10, Number.parseInt(params.get("limit") || "30", 10) || 30));
    const offset = (page - 1) * limit;

    const conditions: string[] = ["is_active = TRUE"];
    const values: unknown[] = [];

    if (freshness === "24h") {
      conditions.push("posted_at >= NOW() - INTERVAL '24 hours'");
    } else if (freshness === "3d") {
      conditions.push("posted_at >= NOW() - INTERVAL '3 days'");
    } else if (freshness === "7d") {
      conditions.push("posted_at >= NOW() - INTERVAL '7 days'");
    } else if (freshness === "21d") {
      conditions.push("(posted_at IS NULL OR posted_at >= NOW() - INTERVAL '21 days')");
    }

    if (city === "hcm_remote") {
      conditions.push("location_city IN ('hcm', 'remote', 'vietnam_other')");
    } else if (city !== "all") {
      values.push(city);
      conditions.push(`location_city = $${values.length}`);
    }

    if (status !== "all") {
      values.push(status);
      conditions.push(`application_status = $${values.length}`);
    }

    if (minScore > 0) {
      values.push(minScore);
      conditions.push(`ai_score >= $${values.length}`);
    }

    if (platform !== "all") {
      values.push(platform);
      conditions.push(
        `EXISTS (SELECT 1 FROM jsonb_array_elements(sightings) s WHERE s->>'platform_code' = ANY(ARRAY[$${values.length}::text, 'ats_' || $${values.length}::text]))`
      );
    }

    if (exclusiveOnly) {
      conditions.push(
        "jsonb_array_length(sightings) = 1 AND sightings->0->>'platform_code' = 'company_web'"
      );
    }

    if (q) {
      values.push(`%${q}%`);
      conditions.push(
        `(title ILIKE $${values.length} OR company_name ILIKE $${values.length} OR tracked_company_name ILIKE $${values.length} OR location_raw ILIKE $${values.length})`
      );
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const countRows = await dbQuery<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM v_jobs_enriched ${whereClause}`,
      values
    );

    const dataValues = [...values, limit, offset];
    const rows = await dbQuery<JobEnrichedRow>(
      `
      SELECT *
      FROM v_jobs_enriched
      ${whereClause}
      ORDER BY
        COALESCE(ai_score, -1) DESC,
        posted_at DESC NULLS LAST,
        last_seen_at DESC,
        id DESC
      LIMIT $${dataValues.length - 1} OFFSET $${dataValues.length}
      `,
      dataValues
    );

    return NextResponse.json({
      ok: true,
      total: Number.parseInt(countRows[0]?.total || "0", 10),
      page,
      limit,
      jobs: rows,
    });
  } catch (error) {
    return handleApiError("GET /api/jobs", error, "Lỗi tải danh sách việc làm");
  }
}
