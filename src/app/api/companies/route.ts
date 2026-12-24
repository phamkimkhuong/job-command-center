import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest } from "@/lib/auth";
import { handleApiError } from "@/lib/api-error";
import { dbQuery } from "@/lib/db";
import type { CompanyRow } from "@/lib/types";
import { normalizeExternalUrl, slugifyText } from "@/lib/url-safety";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const channel = params.get("channel")?.trim() || "";
    const status = params.get("status")?.trim() || "";
    const crawl = params.get("crawl")?.trim() || "";
    const q = params.get("q")?.trim() || "";
    const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(10, Number.parseInt(params.get("limit") || "30", 10) || 30));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (channel && channel !== "all") {
      values.push(channel);
      conditions.push(`c.recruitment_channel = $${values.length}`);
    }

    if (status && status !== "all") {
      values.push(status);
      conditions.push(`c.profile_status = $${values.length}`);
    }

    if (crawl === "enabled") {
      conditions.push("c.crawl_enabled = TRUE");
    } else if (crawl === "disabled") {
      conditions.push("c.crawl_enabled = FALSE");
    } else if (crawl === "failing") {
      conditions.push("c.consecutive_failures > 0");
    }

    if (q) {
      values.push(`%${q}%`);
      conditions.push(
        `(c.name ILIKE $${values.length} OR c.website_domain ILIKE $${values.length} OR c.ats_account_slug ILIKE $${values.length} OR c.careers_url ILIKE $${values.length})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countRows = await dbQuery<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM companies c ${whereClause}`,
      values
    );

    const dataValues = [...values, limit, offset];
    const rows = await dbQuery<CompanyRow>(
      `
      SELECT
        c.*,
        COALESCE(
          (
            SELECT COUNT(*)::int FROM jobs j
            WHERE j.company_id = c.id
              AND j.is_active = TRUE
              AND (j.posted_at IS NULL OR j.posted_at >= NOW() - INTERVAL '21 days')
          ),
          0
        ) AS fresh_jobs_21d
      FROM companies c
      ${whereClause}
      ORDER BY c.crawl_enabled DESC, c.last_crawled_at DESC NULLS LAST, c.id DESC
      LIMIT $${dataValues.length - 1} OFFSET $${dataValues.length}
      `,
      dataValues
    );

    return NextResponse.json({
      ok: true,
      total: Number.parseInt(countRows[0]?.total || "0", 10),
      page,
      limit,
      companies: rows,
    });
  } catch (error) {
    return handleApiError("GET /api/companies", error, "Lỗi tải danh sách công ty");
  }
}

export async function POST(request: NextRequest) {
  const denied = await authorizeMutationRequest(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      name?: string;
      careers_url?: string;
      recruitment_channel?: string;
      is_vietnam_company?: boolean;
      hq_city?: string;
    };

    const name = body.name?.trim();
    const rawUrl = body.careers_url?.trim();
    if (!name || !rawUrl) {
      return NextResponse.json(
        { ok: false, error: "Cần nhập tên công ty và URL trang tuyển dụng" },
        { status: 400 }
      );
    }

    const norm = normalizeExternalUrl(rawUrl);
    if (!norm.valid || !norm.canonicalUrl || !norm.hostname || !norm.origin) {
      return NextResponse.json({ ok: false, error: norm.error || "URL không hợp lệ" }, { status: 400 });
    }

    const slug = slugifyText(`${norm.hostname}-${name}`) || `company-${Date.now()}`;
    const channel = body.recruitment_channel || "unknown";

    const rows = await dbQuery<CompanyRow>(
      `
      INSERT INTO companies (
        slug, name, website_url, website_domain, careers_url,
        recruitment_channel, profile_status, crawl_enabled,
        discovery_source, is_vietnam_company, hq_city
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'manual', FALSE, 'manual_ui', $7, $8)
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        careers_url = EXCLUDED.careers_url,
        recruitment_channel = EXCLUDED.recruitment_channel,
        updated_at = NOW()
      RETURNING *
      `,
      [
        slug,
        name,
        norm.origin,
        norm.hostname,
        norm.canonicalUrl,
        channel,
        body.is_vietnam_company ?? true,
        body.hq_city?.trim() || "hcm",
      ]
    );

    return NextResponse.json({ ok: true, company: rows[0] }, { status: 201 });
  } catch (error) {
    return handleApiError("POST /api/companies", error, "Lỗi thêm công ty");
  }
}
