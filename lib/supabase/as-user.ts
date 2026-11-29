import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "./database.types";

// A Supabase client that acts as the person whose access token this is.
//
// WHY this exists. The service client bypasses RLS, which sounds like more
// power but is the wrong tool for a write: the database decides what an admin
// may do by looking at `auth.uid()`, and the service client has no user, so
// `public.is_super_admin()` is false for it. `set_own_stock` then refuses with
// `not allowed`, which is exactly what the phone app was told when it tried to
// put something on the shelf.
//
// The website has never had this problem because its server actions use the
// cookie-backed client, which carries the signed-in user. This is the same
// thing for a bearer token: the caller has already been verified by
// requireSuperAdminBearer, and the database then applies its own rules to that
// same person, so the app and the website behave identically.
//
// Reads can keep using the service client. This is for writing.
export function createUserClient(accessToken: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // The publishable key is the right one here: authority comes from the token
  // in the header, not from the key.
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !accessToken) return null;

  return createSupabaseClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
