import { NextResponse } from "next/server";
import { formatDbError, isDbConnectivityError } from "./db";

/**
 * Logs structured server diagnostics and returns a consistent JSON error response
 * (503 for DB connectivity/config errors, 500 for unexpected SQL/runtime errors).
 */
export function handleApiError(
  scope: string,
  error: unknown,
  fallback: string
) {
  const message = formatDbError(error, fallback);
  const status = isDbConnectivityError(error) ? 503 : 500;
  console.error(`[${scope}]`, message, error);
  return NextResponse.json({ ok: false, error: message }, { status });
}
