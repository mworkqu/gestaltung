"use client";

// Tells the cookie notice whether this browser is a staff member's, so the
// Analytics tag can be configured with `traffic_type: internal` BEFORE its
// first hit. A visitor with no account costs nothing here; a signed-in account
// costs one read of its own profile row per browser tab (then sessionStorage).

import { useEffect, useState } from "react";

import { useAuth } from "@/components/auth/auth-provider";
import { ROLE_CACHE_KEY, parseCachedRole, serializeRole, trafficKind, type TrafficKind } from "@/lib/analytics/staff";
import { loadSupabase } from "@/lib/supabase/lazy";

export function useTrafficKind(): TrafficKind {
  const { ready, user } = useAuth();
  const userId = user && user.is_anonymous !== true ? user.id : null;
  // The role belongs to one account: a role read for another id is ignored.
  const [known, setKnown] = useState<{ userId: string; role: string | null } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const done = (role: string | null, remember: boolean) => {
      if (!alive) return;
      if (remember) {
        try {
          window.sessionStorage.setItem(ROLE_CACHE_KEY, serializeRole(userId, role));
        } catch {
          // No storage: the next page simply asks again.
        }
      }
      setKnown({ userId, role });
    };

    let cached: string | null | undefined;
    try {
      cached = parseCachedRole(window.sessionStorage.getItem(ROLE_CACHE_KEY), userId);
    } catch {
      cached = undefined;
    }
    if (cached !== undefined) {
      done(cached, false);
      return;
    }

    void (async () => {
      try {
        const supabase = await loadSupabase();
        const { data, error } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", userId)
          .maybeSingle<{ role: string }>();
        // A failed read is not remembered, so the next page tries again.
        done(error ? null : (data?.role ?? null), !error);
      } catch {
        done(null, false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId]);

  return trafficKind({
    authReady: ready,
    user,
    role: userId && known?.userId === userId ? known.role : undefined,
  });
}
