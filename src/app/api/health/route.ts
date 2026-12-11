import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/lib/db";
import { isAuthProtectionEnabled } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await checkDatabaseHealth();
  return NextResponse.json(
    {
      ok: db.connected,
      service: "job-command-center",
      database: db,
      authEnabled: isAuthProtectionEnabled(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
    { status: db.connected ? 200 : 503 }
  );
}
