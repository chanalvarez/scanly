"use client";

import { useState, useEffect, useCallback } from "react";

export interface AppSettings {
  offlineMode: boolean;
  lowStockThreshold: number;
}

export const MIN_THRESHOLD = 1;
export const MAX_THRESHOLD = 20;

export const DEFAULT_SETTINGS: AppSettings = {
  offlineMode: false,
  lowStockThreshold: 5,
};

const STORAGE_KEY = "scanly-settings";

/** Never trust localStorage: coerce anything odd back to a valid settings object. */
function sanitize(raw: unknown): AppSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const t = r.lowStockThreshold;
  const threshold =
    typeof t === "number" && Number.isFinite(t)
      ? Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, Math.round(t)))
      : DEFAULT_SETTINGS.lowStockThreshold;
  return { offlineMode: r.offlineMode === true, lowStockThreshold: threshold };
}

function loadSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return sanitize(JSON.parse(raw));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(settings: AppSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new Event("scanly-settings-change"));
  } catch {}
}

export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    setSettings(loadSettings());
    const handleChange = () => setSettings(loadSettings());
    window.addEventListener("scanly-settings-change", handleChange);
    return () => window.removeEventListener("scanly-settings-change", handleChange);
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    // Always merge onto what is stored, so two components updating at once can't overwrite each other.
    const next = sanitize({ ...loadSettings(), ...patch });
    setSettings(next);
    saveSettings(next);
  }, []);

  return { settings, updateSettings };
}
