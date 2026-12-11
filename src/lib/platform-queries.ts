import { dbQuery } from "./db";
import type { PlatformRow } from "./types";

/**
 * Queries recruitment platforms while consolidating legacy `ats_*` codes
 * (created by earlier probe runs) into their canonical platform rows.
 */
export async function fetchConsolidatedPlatforms(): Promise<PlatformRow[]> {
  return dbQuery<PlatformRow>(`
    WITH per_code AS (
      SELECT
        CASE
          WHEN p.code LIKE 'ats\\_%' ESCAPE '\\' THEN SUBSTRING(p.code FROM 5)
          ELSE p.code
        END AS canonical_code,
        p.code,
        p.name,
        p.platform_group,
        p.region,
        p.base_url,
        p.scan_method,
        p.is_tracked,
        p.last_scanned_at,
        p.notes,
        COUNT(js.id)::int AS raw_sightings,
        COUNT(js.id) FILTER (WHERE js.is_live = TRUE)::int AS raw_live
      FROM platforms p
      LEFT JOIN job_sightings js ON js.platform_code = p.code
      GROUP BY p.code
    )
    SELECT
      canonical_code AS code,
      COALESCE(MAX(name) FILTER (WHERE code = canonical_code), MAX(name)) AS name,
      COALESCE(MAX(platform_group) FILTER (WHERE code = canonical_code), MAX(platform_group)) AS platform_group,
      COALESCE(MAX(region) FILTER (WHERE code = canonical_code), MAX(region)) AS region,
      COALESCE(MAX(base_url) FILTER (WHERE code = canonical_code), MAX(base_url)) AS base_url,
      COALESCE(MAX(scan_method) FILTER (WHERE code = canonical_code), MAX(scan_method)) AS scan_method,
      BOOL_OR(is_tracked) AS is_tracked,
      MAX(last_scanned_at) AS last_scanned_at,
      COALESCE(MAX(notes) FILTER (WHERE code = canonical_code), MAX(notes)) AS notes,
      SUM(raw_sightings)::int AS sightings_count,
      SUM(raw_live)::int AS live_jobs_count
    FROM per_code
    GROUP BY canonical_code
    ORDER BY region ASC, sightings_count DESC, name ASC
  `);
}
