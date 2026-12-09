import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions, authCookiePolicy, getAllowedAuthEmail } from "./policy";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const isLogin = request.nextUrl.pathname === "/login";
  const isFichaCsv = request.nextUrl.pathname === "/api/parametros/ficha-crianza/csv";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let hasClaims = false;
  const allowedEmail = getAllowedAuthEmail();
  let reason = allowedEmail ? "session" : "configuration";

  if (allowedEmail) {
    try {
      if (!url || !key) throw new Error("Falta configurar Supabase Auth.");

      const policy = authCookiePolicy();
      const sdkHeaders = new Headers();
      const supabase = createServerClient(url, key, {
        cookieOptions: policy,
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll(cookiesToSet, headers) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            const previousCookies = response.cookies.getAll();
            response = NextResponse.next({ request });
            previousCookies.forEach((cookie) => response.cookies.set(cookie));
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, authCookieOptions(options, policy));
            });
            Object.entries(headers ?? {}).forEach(([name, value]) => sdkHeaders.set(name, value));
            sdkHeaders.forEach((value, name) => response.headers.set(name, value));
          },
        },
      });

      const { data, error } = await supabase.auth.getClaims();
      hasClaims = !error && !!data?.claims;
      if (error && (!error.status || error.status >= 500)) reason = "unavailable";
    } catch {
      reason = "unavailable";
    }
  }

  // GET y HEAD reciben el no-store exacto del handler; Next resuelve los demás métodos.
  if (isFichaCsv && (request.method === "GET" || request.method === "HEAD")) {
    response.headers.delete("Cache-Control");
    return response;
  }

  // Login decides using getUser(), never claims alone: avoids stale-account loops.
  if (!hasClaims && !isLogin && !isFichaCsv) {
    const destination = request.nextUrl.clone();
    destination.pathname = "/login";
    destination.search = "";
    destination.searchParams.set("reason", reason);
    const redirected = NextResponse.redirect(destination);
    response.cookies.getAll().forEach((cookie) => redirected.cookies.set(cookie));
    for (const header of ["cache-control", "expires", "pragma"]) {
      const value = response.headers.get(header);
      if (value) redirected.headers.set(header, value);
    }
    response = redirected;
  }

  response.headers.set("Cache-Control", "private, no-store, max-age=0, must-revalidate");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  return response;
}
