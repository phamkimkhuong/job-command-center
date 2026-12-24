import { dbQuery, withDbTransaction } from "./db";
import type { ProbeJobPreview, ProbeResult } from "./types";

export interface SavedProbeSummary {
  companyId: number;
  changed: boolean;
  keptSubmitted: number;
  newJobsInserted: number;
  updatedJobs: number;
  sightingsRecorded: number;
}

/**
 * Checks which dedupe_keys from a probe already exist in PostgreSQL so preview mode
 * can highlight brand-new vs already tracked jobs before saving.
 */
export async function findExistingDedupeKeys(keys: string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await dbQuery<{ dedupe_key: string }>(
    "SELECT dedupe_key FROM jobs WHERE dedupe_key = ANY($1::text[])",
    [keys]
  );
  return new Set(rows.map((r) => r.dedupe_key));
}

function resolvePlatformMetadata(platformCode: string): {
  name: string;
  group: "company_web" | "domestic_board" | "international_board" | "ats_platform";
  region: "domestic" | "international";
  scanMethod: "ats_api" | "rss_api" | "sitemap_html" | "crawl4ai" | "brave_pd";
} {
  const map: Record<
    string,
    {
      name: string;
      group: "company_web" | "domestic_board" | "international_board" | "ats_platform";
      region: "domestic" | "international";
      scanMethod: "ats_api" | "rss_api" | "sitemap_html" | "crawl4ai" | "brave_pd";
    }
  > = {
    company_web: {
      name: "Website Công Ty (1st-Party)",
      group: "company_web",
      region: "domestic",
      scanMethod: "sitemap_html",
    },
    base_vn: {
      name: "Base E-Hiring (VN)",
      group: "domestic_board",
      region: "domestic",
      scanMethod: "crawl4ai",
    },
    lever: {
      name: "Lever ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "ats_api",
    },
    greenhouse: {
      name: "Greenhouse ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "ats_api",
    },
    ashby: {
      name: "Ashby ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "ats_api",
    },
    workable: {
      name: "Workable ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "ats_api",
    },
    smartrecruiters: {
      name: "SmartRecruiters ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "ats_api",
    },
    recruitee: {
      name: "Recruitee ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "ats_api",
    },
    breezy: {
      name: "Breezy HR ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "ats_api",
    },
    teamtailor: {
      name: "Teamtailor ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "rss_api",
    },
    workday: {
      name: "Workday ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "crawl4ai",
    },
    manatal: {
      name: "Manatal ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "crawl4ai",
    },
    personio: {
      name: "Personio ATS",
      group: "ats_platform",
      region: "international",
      scanMethod: "crawl4ai",
    },
  };

  return (
    map[platformCode] || {
      name: platformCode,
      group: "company_web",
      region: "domestic",
      scanMethod: "sitemap_html",
    }
  );
}

/**
 * Transactionally saves a probed company profile, its open kept jobs, and
 * multi-platform sighting records (linking cross-source duplicates when matched).
 */
export async function saveProbeResultToDb(
  probe: ProbeResult,
  options: { onlyKept?: boolean; discoverySource?: string } = {}
): Promise<SavedProbeSummary> {
  const onlyKept = options.onlyKept ?? true;
  const jobsToPersist: ProbeJobPreview[] = onlyKept
    ? probe.jobs.filter((j) => j.kept)
    : probe.jobs;

  return withDbTransaction(async (client) => {
    const platformMeta = resolvePlatformMetadata(probe.platformCode);

    await client.query(
      `
      INSERT INTO platforms (code, name, platform_group, region, base_url, scan_method, is_tracked, last_scanned_at)
      VALUES ($1, $2, $3, $4, $5, $6, TRUE, NOW())
      ON CONFLICT (code) DO UPDATE SET
        last_scanned_at = NOW()
      `,
      [
        probe.platformCode,
        platformMeta.name,
        platformMeta.group,
        platformMeta.region,
        probe.atsProvider ? null : probe.websiteUrl,
        platformMeta.scanMethod,
      ]
    );

    const existingCompanyRes = await client.query<{
      id: number;
      last_content_hash: string | null;
    }>("SELECT id, last_content_hash FROM companies WHERE slug = $1 LIMIT 1", [
      probe.companySlug,
    ]);
    const prevHash = existingCompanyRes.rows[0]?.last_content_hash || null;
    const changed = prevHash !== probe.contentHash;

    // Prevent idx_companies_domain unique constraint violation when two slugs share a host
    // (e.g. multi-tenant ATS hosts like careers-page.com or subdomain vs root domain).
    let safeWebsiteDomain: string | null = probe.websiteDomain?.trim() || null;
    if (safeWebsiteDomain) {
      const domainCollisionRes = await client.query<{ id: number }>(
        `
        SELECT id
        FROM companies
        WHERE website_domain IS NOT NULL
          AND LOWER(website_domain) = LOWER($1)
          AND slug <> $2
        LIMIT 1
        `,
        [safeWebsiteDomain, probe.companySlug]
      );
      if (domainCollisionRes.rows[0]) {
        safeWebsiteDomain = null;
      }
    }

    const isVietnamCompany =
      probe.websiteDomain.endsWith(".vn") ||
      probe.jobs.some((j) => j.location_city === "hcm" || j.location_city === "hanoi");

    const crawlEnabled =
      !probe.blockedReason &&
      ["ats_api", "sitemap_xml", "schema_jsonld", "html_ssr"].includes(probe.detectedChannel);

    const probeOutcome = probe.blockedReason
      ? "blocked"
      : probe.stats.keptCount > 0
        ? "ok_has_jobs"
        : probe.stats.totalExtracted > 0
          ? "ok_filtered_zero"
          : probe.atsProvider
            ? "ok_no_openings"
            : "empty_parser";

    const companyRes = await client.query<{ id: number }>(
      `
      INSERT INTO companies (
        slug, name, website_url, website_domain, careers_url, sitemap_url,
        recruitment_channel, ats_provider, ats_account_slug,
        profile_status, last_profiled_at, profile_notes,
        crawl_enabled, crawl_delay_seconds, last_crawled_at, last_content_hash,
        open_jobs_count, consecutive_failures, last_error,
        discovery_source, is_vietnam_company, hq_city
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9,
        $10, NOW(), $11::jsonb,
        $12, $13, NOW(), $14,
        $15, $16, $17,
        $18, $19, $20
      )
      ON CONFLICT (slug) DO UPDATE SET
        name = COALESCE(NULLIF(EXCLUDED.name, ''), companies.name),
        website_url = COALESCE(EXCLUDED.website_url, companies.website_url),
        website_domain = COALESCE(EXCLUDED.website_domain, companies.website_domain),
        careers_url = COALESCE(EXCLUDED.careers_url, companies.careers_url),
        sitemap_url = COALESCE(EXCLUDED.sitemap_url, companies.sitemap_url),
        recruitment_channel = EXCLUDED.recruitment_channel,
        ats_provider = COALESCE(EXCLUDED.ats_provider, companies.ats_provider),
        ats_account_slug = COALESCE(EXCLUDED.ats_account_slug, companies.ats_account_slug),
        profile_status = EXCLUDED.profile_status,
        last_profiled_at = NOW(),
        profile_notes = EXCLUDED.profile_notes,
        crawl_enabled = EXCLUDED.crawl_enabled,
        crawl_delay_seconds = EXCLUDED.crawl_delay_seconds,
        last_crawled_at = NOW(),
        last_content_hash = EXCLUDED.last_content_hash,
        open_jobs_count = EXCLUDED.open_jobs_count,
        consecutive_failures = CASE WHEN EXCLUDED.last_error IS NULL THEN 0 ELSE companies.consecutive_failures + 1 END,
        last_error = EXCLUDED.last_error,
        updated_at = NOW()
      RETURNING id
      `,
      [
        probe.companySlug,
        probe.companyName,
        probe.websiteUrl,
        safeWebsiteDomain,
        probe.careersUrl,
        probe.sitemapUrl,
        probe.detectedChannel,
        probe.atsProvider,
        probe.atsAccountSlug,
        probe.blockedReason ? "failed" : "profiled",
        JSON.stringify({
          robots_found: probe.robotsFound,
          robots_allowed: probe.robotsAllowed,
          sitemaps_checked: probe.sitemapUrlsChecked,
          schema_jsonld_count: probe.schemaJsonLdCount,
          raw_jobs_seen: probe.stats.totalExtracted,
          kept_jobs_count: probe.stats.keptCount,
          dropped_jobs_count: probe.stats.droppedCount,
          fresh_21d_count: probe.stats.fresh21dCount,
          probe_outcome: probeOutcome,
          notes: probe.notes,
        }),
        crawlEnabled,
        probe.crawlDelaySeconds,
        probe.contentHash,
        jobsToPersist.length,
        probe.blockedReason ? 1 : 0,
        probe.blockedReason,
        options.discoverySource || "live_probe",
        isVietnamCompany,
        probe.jobs.find((j) => j.location_city === "hcm") ? "hcm" : null,
      ]
    );

    const companyId = companyRes.rows[0].id;
    let newJobsInserted = 0;
    let updatedJobs = 0;
    let sightingsRecorded = 0;

    for (const job of jobsToPersist) {
      let existingJobId: number | null = null;
      const byDedupe = await client.query<{ id: number }>(
        "SELECT id FROM jobs WHERE dedupe_key = $1 LIMIT 1",
        [job.dedupe_key]
      );
      if (byDedupe.rows[0]) {
        existingJobId = byDedupe.rows[0].id;
      } else if (job.cross_source_key) {
        const byCross = await client.query<{ id: number }>(
          `
          SELECT id FROM jobs
          WHERE cross_source_key = $1
            AND last_seen_at >= NOW() - INTERVAL '45 days'
          ORDER BY id ASC
          LIMIT 1
          `,
          [job.cross_source_key]
        );
        if (byCross.rows[0]) {
          existingJobId = byCross.rows[0].id;
        }
      }

      let resolvedJobId: number;
      if (existingJobId) {
        await client.query(
          `
          UPDATE jobs SET
            company_id = COALESCE(company_id, $2),
            title = COALESCE(NULLIF($3, ''), title),
            location_raw = COALESCE($4, location_raw),
            location_city = COALESCE($5, location_city),
            work_mode = COALESCE($6, work_mode),
            posted_at = COALESCE($7::timestamptz, posted_at),
            tech_tags = CASE WHEN cardinality($8::text[]) > 0 THEN $8::text[] ELSE tech_tags END,
            description_text = COALESCE(NULLIF($9, ''), description_text),
            is_active = TRUE,
            last_seen_at = NOW()
          WHERE id = $1
          `,
          [
            existingJobId,
            companyId,
            job.title,
            job.location_raw,
            job.location_city,
            job.work_mode,
            job.posted_at,
            job.tech_tags,
            job.description_text,
          ]
        );
        resolvedJobId = existingJobId;
        updatedJobs += 1;
      } else {
        const inserted = await client.query<{ id: number }>(
          `
          INSERT INTO jobs (
            company_id, first_seen_platform, dedupe_key, cross_source_key,
            source_platform, external_job_id, job_url, apply_url,
            title, company_name, location_raw, location_city,
            work_mode, employment_type, salary_raw, tech_tags,
            description_text, posted_at, is_active, first_seen_at, last_seen_at
          )
          VALUES (
            $1, $2, $3, $4,
            $5, $6, $7, $8,
            $9, $10, $11, $12,
            $13, $14, $15, $16::text[],
            $17, $18::timestamptz, TRUE, NOW(), NOW()
          )
          RETURNING id
          `,
          [
            companyId,
            probe.platformCode,
            job.dedupe_key,
            job.cross_source_key,
            probe.atsProvider || probe.platformCode,
            job.external_job_id,
            job.job_url,
            job.apply_url,
            job.title,
            probe.companyName,
            job.location_raw,
            job.location_city,
            job.work_mode,
            job.employment_type,
            job.salary_raw,
            job.tech_tags,
            job.description_text,
            job.posted_at,
          ]
        );
        resolvedJobId = inserted.rows[0].id;
        newJobsInserted += 1;
      }

      await client.query(
        `
        INSERT INTO job_sightings (
          job_id, platform_code, company_id, external_url,
          external_job_id, raw_title, posted_at, is_live, first_seen_at, last_seen_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, TRUE, NOW(), NOW())
        ON CONFLICT (job_id, platform_code) DO UPDATE SET
          company_id = COALESCE(EXCLUDED.company_id, job_sightings.company_id),
          external_url = EXCLUDED.external_url,
          raw_title = EXCLUDED.raw_title,
          posted_at = COALESCE(EXCLUDED.posted_at, job_sightings.posted_at),
          is_live = TRUE,
          last_seen_at = NOW()
        `,
        [
          resolvedJobId,
          probe.platformCode,
          companyId,
          job.job_url,
          job.external_job_id,
          job.title,
          job.posted_at,
        ]
      );
      sightingsRecorded += 1;
    }

    return {
      companyId,
      changed,
      keptSubmitted: jobsToPersist.length,
      newJobsInserted,
      updatedJobs,
      sightingsRecorded,
    };
  });
}
