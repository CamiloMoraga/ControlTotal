import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authCookieOptions, authCookiePolicy, getAllowedAuthEmail } from "./policy";

// Only Server Actions / Route Handlers may opt into cookie writes.
export async function createClient({ canWriteCookies = false } = {}) {
  if (!getAllowedAuthEmail()) throw new Error("El acceso no está configurado.");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) throw new Error("Falta configurar Supabase Auth.");

  const cookieStore = await cookies();
  const policy = authCookiePolicy();
  return createServerClient(url, key, {
    cookieOptions: policy,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        // Server Components cannot write cookies. Proxy already refreshed them.
        // Do not catch SDK/authentication errors or errors in writable contexts.
        if (!canWriteCookies) return;
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, authCookieOptions(options, policy));
        });
      },
    },
  });
}

// Also clear the local session if Auth is unavailable during signOut().
// Match only this project's default SDK cookie and its numbered chunks.
export async function clearAuthCookies() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("No se pudo identificar la sesión local.");
  const { hostname, protocol } = new URL(url);
  if (!hostname || !["http:", "https:"].includes(protocol)) {
    throw new Error("No se pudo identificar la sesión local.");
  }
  const name = `sb-${hostname.split(".")[0]}-auth-token`;
  const cookieStore = await cookies();
  const expiration = authCookieOptions({ maxAge: 0 }, authCookiePolicy());
  cookieStore.getAll().forEach((cookie) => {
    const suffix = cookie.name.slice(name.length);
    if (cookie.name === name || cookie.name.startsWith(name) && /^\.\d+$/.test(suffix)) {
      cookieStore.set(cookie.name, "", expiration);
    }
  });
}
