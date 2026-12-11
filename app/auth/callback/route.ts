import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

function sanitizeNextPath(nextParam: string | null): string {
  if (!nextParam) return "/?view=dashboard";
  if (nextParam.startsWith("/") && !nextParam.startsWith("//")) {
    return nextParam;
  }
  return "/?view=dashboard";
}

function buildRedirectUrl(request: Request, origin: string, path: string): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const isLocalEnv = process.env.NODE_ENV === "development";
  if (!isLocalEnv && forwardedHost) {
    return `https://${forwardedHost}${path}`;
  }
  return `${origin}${path}`;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error_description") || searchParams.get("error");
  const next = sanitizeNextPath(searchParams.get("next"));

  if (oauthError) {
    return NextResponse.redirect(
      buildRedirectUrl(request, origin, `/?auth_error=${encodeURIComponent(oauthError)}`)
    );
  }

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(buildRedirectUrl(request, origin, next));
      }
      return NextResponse.redirect(
        buildRedirectUrl(
          request,
          origin,
          `/?auth_error=${encodeURIComponent(error.message || "Authentication failed. Please try again.")}`
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not complete authentication.";
      return NextResponse.redirect(
        buildRedirectUrl(request, origin, `/?auth_error=${encodeURIComponent(msg)}`)
      );
    }
  }

  return NextResponse.redirect(
    buildRedirectUrl(request, origin, `/?auth_error=${encodeURIComponent("Missing authentication code. Please try signing in again.")}`)
  );
}
