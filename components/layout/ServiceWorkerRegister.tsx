"use client";

import { useEffect } from "react";

/**
 * next-pwa generates /sw.js but only auto-registers it for the Pages Router, so the App Router
 * needs this one-liner. Production only (the service worker is disabled in `next dev`).
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* offline support just won't be available; the app still works online */
    });
  }, []);
  return null;
}
