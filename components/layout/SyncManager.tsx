"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { flushQueue, getQueue, type FlushResult } from "@/lib/offline-queue";
import { useSettings } from "@/lib/use-settings";

function report(r: FlushResult) {
  if (r.synced > 0) toast.success(`${r.synced} change${r.synced > 1 ? "s" : ""} synced successfully`);
  if (r.failed > 0) toast.error(`${r.failed} change${r.failed > 1 ? "s" : ""} couldn't sync yet. Will retry.`);
  r.reasons.forEach((reason) => toast.warning("A change was rejected and dropped", { description: reason, duration: 8000 }));
}

/**
 * Uploads offline stock changes automatically from ANY page (scanner, settings, inventory):
 * - when the device comes back online
 * - when the app is opened while online with changes still waiting (unless "Offline mode" is on)
 */
export function SyncManager() {
  const { settings } = useSettings();
  const offlineModeRef = useRef(settings.offlineMode);
  offlineModeRef.current = settings.offlineMode;
  const startedRef = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => {
    const sync = async () => {
      if (offlineModeRef.current || busyRef.current) return;
      busyRef.current = true;
      try {
        const waiting = (await getQueue()).length;
        if (waiting === 0) return;
        toast.info(`Back online: syncing ${waiting} pending change${waiting > 1 ? "s" : ""}…`);
        report(await flushQueue());
      } finally {
        busyRef.current = false;
      }
    };
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, []);

  // Once per app start: flush leftovers from a previous offline session
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const timer = setTimeout(async () => {
      if (!navigator.onLine || offlineModeRef.current) return;
      if ((await getQueue()).length === 0) return;
      report(await flushQueue());
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  return null;
}
