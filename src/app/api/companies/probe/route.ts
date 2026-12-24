import { NextResponse, type NextRequest } from "next/server";
import { authorizeMutationRequest } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/db";
import { findExistingDedupeKeys, saveProbeResultToDb } from "@/lib/persistence";
import { probeCompanyUrl } from "@/lib/probe";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = await authorizeMutationRequest(request);
  if (denied) return denied;

  try {
    const body = (await request.json()) as {
      url?: string;
      action?: "preview" | "save";
      maxDetailFetches?: number;
    };

    const rawUrl = body.url?.trim();
    if (!rawUrl) {
      return NextResponse.json(
        { ok: false, error: "Vui lòng nhập URL trang tuyển dụng hoặc link ATS của công ty" },
        { status: 400 }
      );
    }

    const action = body.action === "save" ? "save" : "preview";
    const maxDetailFetches = Math.min(10, Math.max(1, body.maxDetailFetches ?? 5));

    const probe = await probeCompanyUrl(rawUrl, { maxDetailFetches });

    // Annotate which jobs are already stored in PostgreSQL when DB is available
    if (isDatabaseConfigured() && probe.jobs.length > 0) {
      try {
        const existingSet = await findExistingDedupeKeys(probe.jobs.map((j) => j.dedupe_key));
        for (const job of probe.jobs) {
          job.already_in_db = existingSet.has(job.dedupe_key);
        }
        probe.stats.alreadyInDbCount = probe.jobs.filter((j) => j.already_in_db).length;
        probe.stats.newVsDbCount = probe.jobs.length - probe.stats.alreadyInDbCount;
      } catch {
        // Keep probe usable even if DB check temporarily fails
      }
    }

    let savedSummary = null;
    if (action === "save") {
      if (!isDatabaseConfigured()) {
        return NextResponse.json(
          {
            ok: false,
            probe,
            error: "Chưa cấu hình DATABASE_URL nên chưa thể lưu vào PostgreSQL.",
          },
          { status: 503 }
        );
      }
      savedSummary = await saveProbeResultToDb(probe, {
        onlyKept: true,
        discoverySource: "live_probe_ui",
      });
    }

    return NextResponse.json({
      ok: true,
      action,
      probe,
      saved: savedSummary,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Lỗi chạy Live Company Probe",
      },
      { status: 400 }
    );
  }
}
