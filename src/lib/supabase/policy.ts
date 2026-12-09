import type { CookieOptions } from "@supabase/ssr";

export function normalizeEmail(email: string | undefined) {
  const normalized = email?.trim().toLowerCase();
  // Exact comparison only: no aliases, dot removal, or provider-specific rules.
  return normalized && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
    ? normalized
    : null;
}

export function getAllowedAuthEmail(env = process.env) {
  // Deployment metadata is a defense in depth, not a substitute for isolating credentials.
  return env.VERCEL_ENV === "preview" ? null : normalizeEmail(env.CONTROL_USER_EMAIL);
}

export function authCookiePolicy(env = process.env) {
  const localHttp = env.NODE_ENV === "development" && env.CONTROL_AUTH_LOCAL_HTTP === "1"
    && !Object.keys(env).some((key) => key === "VERCEL" || key.startsWith("VERCEL_"));
  return { httpOnly: true, sameSite: "lax", path: "/", secure: !localHttp } as const;
}

export function authCookieOptions(options: CookieOptions, policy: ReturnType<typeof authCookiePolicy>) {
  const hostOnly = { ...options, ...policy };
  delete hostOnly.domain;
  return hostOnly;
}
