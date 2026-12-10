import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "./database.types";
import { supabaseCookieOptionsForHost } from "./cookie-options";
import { requireSupabaseEnv } from "./env";

// Browser-side Supabase client. Reads only the public (NEXT_PUBLIC_*) env vars,
// so nothing secret ever reaches the browser. Used by the auth forms.
export function createClient() {
  const { url, anonKey } = requireSupabaseEnv();
  return createBrowserClient<Database>(url, anonKey, {
    // The address picks the session cookie: staff addresses share their own (lib/hosts/site.ts).
    cookieOptions: supabaseCookieOptionsForHost(typeof window === "undefined" ? null : window.location.host),
  });
}
