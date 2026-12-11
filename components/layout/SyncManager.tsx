"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { flushQueue, getQueue } from "@/lib/offline-queue";
import { useSettings } from "@/lib/use-settings";

/**
 * Uploads offline changes automatically from ANY page (scanner, settings, dashboard):
 * - when the device comes back online
 * - when the app is opened while online with changes still waiting (unless "Offline mode" is on)
 */
export function SyncManager() {
  const { settings } = useSettings();
  const offlineModeRef = useRef(settings.offlineMode);
  offlineModeRef.current = settings.offlineMode;
  const startedRef = useRef(false);

  useEffect(() => {
    const sync = async () => {
      const waiting = getQueue().length;
      if (waiting === 0) return;
      toast.info(`Back online — syncing ${waiting} pending change${waiting > 1 ? "s" : ""}…`);
      const { synced, failed, discarded } = await flushQueue();
      if (synced > 0) toast.success(`${synced} change${synced > 1 ? "s" : ""} synced successfully`);
      if (failed > 0) toast.error(`${failed} change${failed > 1 ? "s" : ""} failed to sync — will retry`);
      if (discarded > 0)
        toast.warning(
          `${discarded} change${discarded > 1 ? "s were" : " was"} rejected by the server and dropped (deleted or duplicate item).`
        );
    };

    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, []);

  // Once per app start: flush leftovers from a previous offline session
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (!navigator.onLine || offlineModeRef.current || getQueue().length === 0) return;
    const timer = setTimeout(() => {
      if (!offlineModeRef.current) void flushQueue().then((r) => {
        if (r.synced > 0) toast.success(`${r.synced} offline change${r.synced > 1 ? "s" : ""} synced`);
        if (r.discarded > 0) toast.warning(`${r.discarded} change${r.discarded > 1 ? "s were" : " was"} rejected by the server and dropped.`);
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  return null;
}
