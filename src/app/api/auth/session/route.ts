import { NextResponse, type NextRequest } from "next/server";
import { getRequestAccessState, SESSION_COOKIE_NAME } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const access = await getRequestAccessState(token);
  return NextResponse.json({
    ok: true,
    ...access,
  });
}
