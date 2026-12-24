import { NextResponse, type NextRequest } from "next/server";
import { checkDatabaseHealth } from "@/lib/db";
import { isAuthProtectionEnabled, isPublicReadOnlyMode } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("liveness") === "1") {
    return NextResponse.json(
      { ok: true, service: "job-command-center", mode: "liveness" },
      { status: 200 }
    );
  }

  const db = await checkDatabaseHealth();
  return NextResponse.json(
    {
      ok: db.connected,
      service: "job-command-center",
      database: db,
      authEnabled: isAuthProtectionEnabled(),
      publicReadOnly: isPublicReadOnlyMode(),
      cronSecretConfigured: Boolean(process.env.CRON_SECRET?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
    { status: db.connected ? 200 : 503 }
  );
}
