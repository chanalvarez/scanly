"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { idbClearAll, idbGetMeta, idbSetMeta } from "@/lib/idb";
import { flushQueue, getQueue } from "@/lib/offline-queue";
import { isNetworkError } from "@/lib/validation";
import type { Profile, Role } from "@/types/inventory";

export interface SessionStore {
  id: string;
  name: string;
  address: string | null;
  contact: string | null;
}

interface SessionValue {
  status: "loading" | "signed-out" | "signed-in";
  user: { id: string; email: string; fullName: string } | null;
  store: SessionStore | null;
  role: Role | null;
  isAdmin: boolean;
  /** True when we're running from the cached profile (no connection to verify the session). */
  offline: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<boolean>;
}

const PROFILE_KEY = "profile";
const PUBLIC_PATHS = ["/login", "/register"];
const isPublicPath = (p: string) => PUBLIC_PATHS.includes(p) || p.startsWith("/auth/");

const AuthContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useSession must be used inside <AuthProvider>");
  return ctx;
}

/** Wipe everything stored for the previous account: IndexedDB tables, queue, and cached pages. */
export async function clearAllLocalData() {
  await idbClearAll();
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("scanly-pages") || k.includes("supabase")).map((k) => caches.delete(k)));
    }
  } catch {
    /* ignore */
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<SessionValue["status"]>("loading");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [offline, setOffline] = useState(false);
  const resolving = useRef(false);
  const lastCheck = useRef(0);

  const goSignedOut = useCallback(async (reason?: "deactivated") => {
    setProfile(null);
    setOffline(false);
    setStatus("signed-out");
    await clearAllLocalData();
    if (reason === "deactivated") {
      router.replace("/login?reason=deactivated");
    }
  }, [router]);

  const resolve = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setStatus("signed-out");
      return;
    }
    if (resolving.current) return;
    resolving.current = true;
    lastCheck.current = Date.now();
    try {
      const cached = (await idbGetMeta<Profile>(PROFILE_KEY)) ?? null;
      const { data, error: sessionError } = await supabase.auth.getSession();
      const session = data.session;

      if (!session) {
        // No readable session. If we're offline (or Supabase is unreachable) and this device has a
        // profile cached from a previous sign-in, keep working instead of logging the user out.
        const unreachable = sessionError ? isNetworkError(sessionError as { code?: string }) || sessionError.name?.includes("Retryable") : false;
        if (cached && (!navigator.onLine || unreachable)) {
          setProfile(cached);
          setOffline(true);
          setStatus("signed-in");
        } else {
          if (cached) await clearAllLocalData();
          setProfile(null);
          setStatus("signed-out");
        }
        return;
      }

      const { data: rpcData, error } = await supabase.rpc("get_my_profile");
      if (error) {
        if (isNetworkError(error) && cached && cached.user_id === session.user.id) {
          setProfile(cached);
          setOffline(true);
          setStatus("signed-in");
        } else if (isNetworkError(error)) {
          setStatus("signed-out");
        } else {
          // The database refused (e.g. the v2 schema isn't installed yet): treat as signed out.
          await supabase.auth.signOut();
          await goSignedOut();
        }
        return;
      }

      const fresh = rpcData as Profile | null;
      if (!fresh) {
        await supabase.auth.signOut();
        await goSignedOut();
        return;
      }
      if (!fresh.is_active) {
        await supabase.auth.signOut();
        await goSignedOut("deactivated");
        return;
      }

      // Different account or store than the cache was built for: drop everything.
      if (cached && (cached.user_id !== fresh.user_id || cached.store_id !== fresh.store_id)) {
        await clearAllLocalData();
      }
      await idbSetMeta(PROFILE_KEY, fresh);
      setProfile(fresh);
      setOffline(false);
      setStatus("signed-in");
    } catch {
      // Unexpected failure while offline: fall back to the cached profile if we have one
      const cached = (await idbGetMeta<Profile>(PROFILE_KEY)) ?? null;
      if (cached) {
        setProfile(cached);
        setOffline(true);
        setStatus("signed-in");
      } else setStatus("signed-out");
    } finally {
      resolving.current = false;
    }
  }, [goSignedOut]);

  useEffect(() => {
    void resolve();
    if (!isSupabaseConfigured) return;
    const { data: sub } = supabase.auth.onAuthStateChange((event: string) => {
      // Don't call supabase from inside this callback directly (can deadlock the auth lock).
      if (event === "SIGNED_OUT") setTimeout(() => void goSignedOut(), 0);
      else if (event === "SIGNED_IN" || event === "USER_UPDATED") setTimeout(() => void resolve(), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [resolve, goSignedOut]);

  // Re-check when the app comes back (detects deactivation / role changes / reconnect)
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === "visible" && navigator.onLine && Date.now() - lastCheck.current > 30_000) void resolve();
    };
    const onOnline = () => void resolve();
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("online", onOnline);
    };
  }, [resolve]);

  // Offline fallback for the server-side redirect: signed-out visitors go to /login with ?next=
  useEffect(() => {
    if (status === "signed-out" && isSupabaseConfigured && !isPublicPath(pathname)) {
      const next = pathname + (typeof window !== "undefined" ? window.location.search : "");
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [status, pathname, router]);

  const signOut = useCallback(async () => {
    // Try to upload pending offline changes first; they'd be lost with the cache otherwise.
    if (navigator.onLine) await flushQueue();
    const pending = (await getQueue()).length;
    if (pending > 0) {
      const ok = window.confirm(
        `You have ${pending} change${pending > 1 ? "s" : ""} that haven't synced yet. Signing out will discard ${pending > 1 ? "them" : "it"}. Sign out anyway?`
      );
      if (!ok) return false;
    }
    try {
      await supabase.auth.signOut();
    } catch {
      /* offline: local session is cleared below anyway */
    }
    await goSignedOut();
    router.replace("/login");
    return true;
  }, [goSignedOut, router]);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user: profile ? { id: profile.user_id, email: profile.email, fullName: profile.full_name } : null,
      store: profile
        ? { id: profile.store_id, name: profile.store_name, address: profile.store_address, contact: profile.store_contact }
        : null,
      role: profile?.role ?? null,
      isAdmin: profile?.role === "admin",
      offline,
      refresh: resolve,
      signOut,
    }),
    [status, profile, offline, resolve, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
