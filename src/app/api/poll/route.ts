import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest, isValidCronRequest } from "@/lib/auth";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import { saveProbeResultToDb } from "@/lib/persistence";
import { probeCompanyUrl } from "@/lib/probe";
import type { CompanyRow, CrawlRunRow } from "@/lib/types";
import { resolveAtsBoardUrl } from "@/lib/url-safety";

export const dynamic = "force-dynamic";

function resolveCrawlTargetUrl(company: CompanyRow): string | null {
  if (company.careers_url?.trim()) {
    return company.careers_url.trim();
  }
  return (
    resolveAtsBoardUrl(company.ats_provider, company.ats_account_slug) ||
    company.website_url?.trim() ||
    null
  );
}

export async function POST(request: NextRequest) {
  const denied = await authorizeMutationRequest(request, { allowCron: true });
  if (denied) return denied;

  let body: { batchSize?: number; channelFilter?: string } = {};
  try {
    body = (await request.json()) as { batchSize?: number; channelFilter?: string };
  } catch {
    body = {};
  }

  const batchSize = Math.min(50, Math.max(1, body.batchSize ?? 10));
  const channelFilter = body.channelFilter?.trim() || "all";

  const params: unknown[] = [];
  let channelClause = `
    AND (
      recruitment_channel IN ('ats_api', 'sitemap_xml', 'schema_jsonld', 'html_ssr')
      OR (recruitment_channel IN ('unknown', 'crawl4ai') AND profile_status = 'pending')
    )
  `;
  if (channelFilter !== "all") {
    params.push(channelFilter);
    channelClause = `AND recruitment_channel = $${params.length}`;
  }
  params.push(batchSize);

  const startedAt = new Date().toISOString();

  try {
    const dueCompanies = await dbQuery<CompanyRow>(
      `
      SELECT *
      FROM companies
      WHERE crawl_enabled = TRUE
        ${channelClause}
      ORDER BY last_crawled_at ASC NULLS FIRST, id ASC
      LIMIT $${params.length}
      `,
      params
    );

    let companiesChecked = 0;
    let companiesChanged = 0;
    let companiesFailed = 0;
    let totalJobsFound = 0;
    let totalNewJobs = 0;

    const perCompanyResults: Array<{
      companyId: number;
      name: string;
      channel: string;
      targetUrl: string | null;
      status: "ok" | "skipped" | "failed";
      jobsFound: number;
      newJobs: number;
      changed: boolean;
      error?: string;
    }> = [];

    for (const company of dueCompanies) {
      const targetUrl = resolveCrawlTargetUrl(company);
      if (!targetUrl) {
        companiesFailed += 1;
        perCompanyResults.push({
          companyId: company.id,
          name: company.name,
          channel: company.recruitment_channel,
          targetUrl: null,
          status: "skipped",
          jobsFound: 0,
          newJobs: 0,
          changed: false,
          error: "Không có URL tuyển dụng hoặc ATS slug",
        });
        continue;
      }

      companiesChecked += 1;
      try {
        const probe = await probeCompanyUrl(targetUrl, { maxDetailFetches: 2 });
        if (probe.blockedReason) {
          companiesFailed += 1;
          const failureThreshold = /HTTP (403|404|410)\b/.test(probe.blockedReason) ? 2 : 5;
          await dbQuery(
            `
            UPDATE companies
            SET
              last_crawled_at = NOW(),
              profile_status = CASE WHEN profile_status = 'pending' THEN 'failed' ELSE profile_status END,
              consecutive_failures = consecutive_failures + 1,
              crawl_enabled = CASE WHEN consecutive_failures + 1 >= $3 THEN FALSE ELSE crawl_enabled END,
              last_error = $2,
              updated_at = NOW()
            WHERE id = $1
            `,
            [company.id, probe.blockedReason, failureThreshold]
          );
          perCompanyResults.push({
            companyId: company.id,
            name: company.name,
            channel: probe.detectedChannel,
            targetUrl,
            status: "failed",
            jobsFound: 0,
            newJobs: 0,
            changed: false,
            error: probe.blockedReason,
          });
          continue;
        }

        // Preserve existing company slug/name/domain stability while enriching probe metadata
        const summary = await saveProbeResultToDb(
          {
            ...probe,
            companySlug: company.slug,
            companyName: company.name || probe.companyName,
            websiteDomain: company.website_domain || probe.websiteDomain,
          },
          { onlyKept: true, discoverySource: company.discovery_source || "round_robin" }
        );

        if (summary.changed) companiesChanged += 1;
        totalJobsFound += summary.keptSubmitted;
        totalNewJobs += summary.newJobsInserted;

        perCompanyResults.push({
          companyId: company.id,
          name: company.name,
          channel: probe.detectedChannel,
          targetUrl,
          status: "ok",
          jobsFound: summary.keptSubmitted,
          newJobs: summary.newJobsInserted,
          changed: summary.changed,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Lỗi quét công ty";
        companiesFailed += 1;
        await dbQuery(
          `
          UPDATE companies
          SET
            last_crawled_at = NOW(),
            consecutive_failures = consecutive_failures + 1,
            crawl_enabled = CASE WHEN consecutive_failures + 1 >= 5 THEN FALSE ELSE crawl_enabled END,
            last_error = $2,
            updated_at = NOW()
          WHERE id = $1
          `,
          [company.id, msg.slice(0, 400)]
        );
        perCompanyResults.push({
          companyId: company.id,
          name: company.name,
          channel: company.recruitment_channel,
          targetUrl,
          status: "failed",
          jobsFound: 0,
          newJobs: 0,
          changed: false,
          error: msg,
        });
      }
    }

    const isScheduledTrigger = isValidCronRequest(
      request.headers.get("authorization"),
      request.headers.get("x-cron-secret")
    );

    const runRows = await dbQuery<CrawlRunRow>(
      `
      INSERT INTO crawl_runs (
        run_type, batch_size, companies_checked, companies_changed,
        companies_failed, jobs_found, new_jobs, details, started_at, finished_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::timestamptz, NOW())
      RETURNING *
      `,
      [
        isScheduledTrigger ? "scheduled" : "round_robin_ui",
        batchSize,
        companiesChecked,
        companiesChanged,
        companiesFailed,
        totalJobsFound,
        totalNewJobs,
        JSON.stringify({ channelFilter, results: perCompanyResults }),
        startedAt,
      ]
    );

    return NextResponse.json({
      ok: true,
      run: runRows[0] || null,
      results: perCompanyResults,
    });
  } catch (error) {
    return handleApiError("POST /api/poll", error, "Lỗi chạy Round-Robin Poller");
  }
}
