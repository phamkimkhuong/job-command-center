import { NextResponse } from "next/server";
import { checkDatabaseHealth, dbQuery } from "@/lib/db";
import type {
  CompanyOverview,
  CrawlRunRow,
  DiscoveryRunRow,
  JobEnrichedRow,
  PlatformRow,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await checkDatabaseHealth();
  if (!health.connected) {
    return NextResponse.json(
      { ok: false, error: health.error, configured: health.configured },
      { status: 503 }
    );
  }

  try {
    const [
      overviewRows,
      freshnessRows,
      platformCounts,
      recentCrawlRuns,
      recentDiscoveryRuns,
      topJobs,
    ] = await Promise.all([
      dbQuery<CompanyOverview>("SELECT * FROM v_company_overview LIMIT 1"),
      dbQuery<{
        total_jobs: string;
        jobs_0_3d: string;
        jobs_4_7d: string;
        jobs_8_21d: string;
        jobs_over_21d: string;
        jobs_unknown_date: string;
        scored_7_plus: string;
        unscored_jobs: string;
        hcm_or_remote_fresh_21d: string;
      }>(`
        SELECT
          COUNT(*)::text AS total_jobs,
          COUNT(*) FILTER (WHERE posted_at >= NOW() - INTERVAL '3 days')::text AS jobs_0_3d,
          COUNT(*) FILTER (WHERE posted_at < NOW() - INTERVAL '3 days' AND posted_at >= NOW() - INTERVAL '7 days')::text AS jobs_4_7d,
          COUNT(*) FILTER (WHERE posted_at < NOW() - INTERVAL '7 days' AND posted_at >= NOW() - INTERVAL '21 days')::text AS jobs_8_21d,
          COUNT(*) FILTER (WHERE posted_at < NOW() - INTERVAL '21 days')::text AS jobs_over_21d,
          COUNT(*) FILTER (WHERE posted_at IS NULL)::text AS jobs_unknown_date,
          COUNT(*) FILTER (WHERE ai_score >= 7)::text AS scored_7_plus,
          COUNT(*) FILTER (WHERE ai_score IS NULL)::text AS unscored_jobs,
          COUNT(*) FILTER (
            WHERE (posted_at IS NULL OR posted_at >= NOW() - INTERVAL '21 days')
              AND location_city IN ('hcm', 'remote', 'vietnam_other')
          )::text AS hcm_or_remote_fresh_21d
        FROM jobs
        WHERE is_active = TRUE
      `),
      dbQuery<PlatformRow>(`
        SELECT
          p.*,
          COUNT(js.id)::int AS sightings_count,
          COUNT(js.id) FILTER (WHERE js.is_live = TRUE)::int AS live_jobs_count
        FROM platforms p
        LEFT JOIN job_sightings js ON js.platform_code = p.code
        GROUP BY p.code
        ORDER BY p.region ASC, p.platform_group ASC, sightings_count DESC
      `),
      dbQuery<CrawlRunRow>(
        "SELECT * FROM crawl_runs ORDER BY started_at DESC LIMIT 8"
      ),
      dbQuery<DiscoveryRunRow>(
        "SELECT * FROM discovery_runs ORDER BY started_at DESC LIMIT 8"
      ),
      dbQuery<JobEnrichedRow>(`
        SELECT * FROM v_jobs_enriched
        WHERE is_active = TRUE
          AND (posted_at IS NULL OR posted_at >= NOW() - INTERVAL '21 days')
        ORDER BY COALESCE(ai_score, -1) DESC, posted_at DESC NULLS LAST, id DESC
        LIMIT 8
      `),
    ]);

    return NextResponse.json({
      ok: true,
      companyOverview: overviewRows[0] || null,
      jobMetrics: freshnessRows[0] || null,
      platforms: platformCounts,
      recentCrawlRuns,
      recentDiscoveryRuns,
      topJobs,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Lỗi truy vấn dữ liệu tổng quan",
      },
      { status: 500 }
    );
  }
}
