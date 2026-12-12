"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { isSupabaseConfigured } from "@/lib/supabase";
import { applyQueue, findCachedByBarcode, getCachedProduct, upsertCached } from "@/lib/offline-cache";
import { fetchProduct, fetchProductByBarcode } from "@/lib/db";
import { parseItemUrl } from "@/lib/item-url";
import { useSession } from "@/lib/auth";
import { useSettings } from "@/lib/use-settings";
import { ScanSuccessAnimation } from "@/components/scanner/ScanSuccessAnimation";
import { ProductCardOverlay } from "@/components/scanner/ProductCardOverlay";
import { Button } from "@/components/ui/button";
import { Loader2, CameraOff, PackagePlus } from "lucide-react";
import type { Product } from "@/types/inventory";

const SCANNER_ID = "html5qr-scanner";
const DEBOUNCE_MS = 2000;
const SCAN_FPS = 20;
const MAX_BARCODE_LENGTH = 512; // label QR codes hold a full URL

// All major retail barcode formats + QR as fallback
const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,       // standard retail (most common)
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,        // North American retail
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,     // warehouse / logistics
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.ITF,          // cartons / outer packaging
  Html5QrcodeSupportedFormats.QR_CODE,      // QR as fallback
];

// Scanning region: wide enough for a retail barcode, tall enough for a label's square QR code.
// Never larger than the camera view, otherwise html5-qrcode throws on small phones.
const FRAME_W = 300;
const FRAME_H = 260;

/**
 * Stop/clear of the previous scanner must finish before the next one starts, otherwise React
 * StrictMode (dev) or fast page switches can leave two cameras fighting over the same <div>.
 */
let teardownChain: Promise<void> = Promise.resolve();

function describeCameraError(err: unknown): string {
  const raw = typeof err === "string" ? err : err instanceof Error ? `${err.name}: ${err.message}` : "";
  const text = raw.toLowerCase();
  if (text.includes("notallowed") || text.includes("permission") || text.includes("denied"))
    return "Camera permission was denied. Allow camera access for this site in your browser settings, then try again.";
  if (text.includes("notfound") || text.includes("no camera") || text.includes("requested device not found"))
    return "No camera found on this device.";
  if (text.includes("notreadable") || text.includes("in use") || text.includes("could not start video"))
    return "The camera is being used by another app. Close it and try again.";
  if (text.includes("secure") || text.includes("https"))
    return "Camera access needs a secure (HTTPS) connection.";
  return raw || "Couldn't start the camera.";
}

type ScanResult =
  | { kind: "navigate"; productId: string }
  | { kind: "card"; product: Product; fromCache?: boolean }
  | { kind: "unknown-barcode"; code: string }
  | { kind: "message"; message: string };

export function QRScanner() {
  const router = useRouter();
  const { isAdmin } = useSession();
  const { settings } = useSettings();
  const offlineModeRef = useRef(settings.offlineMode);
  offlineModeRef.current = settings.offlineMode;
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;

  const lastScannedRef = useRef<string | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupBusyRef = useRef(false);
  const cardOpenRef = useRef(false);
  const mountedRef = useRef(true);

  const [attempt, setAttempt] = useState(0);
  const [isStarted, setIsStarted] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [scannedItem, setScannedItemState] = useState<Product | null>(null);
  const [unknownCode, setUnknownCodeState] = useState<string | null>(null);

  // Scans are ignored while any card is open
  const setScannedItem = useCallback((next: Product | null | ((prev: Product | null) => Product | null)) => {
    setScannedItemState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      cardOpenRef.current = value !== null || cardOpenRef.current;
      return value;
    });
  }, []);
  const setUnknownCode = useCallback((code: string | null) => {
    setUnknownCodeState(code);
  }, []);
  const closeCards = useCallback(() => {
    cardOpenRef.current = false;
    setScannedItemState(null);
    setUnknownCodeState(null);
    lastScannedRef.current = null;
  }, []);

  /** Decide what a decoded text means. Online first; the IndexedDB copy is the offline fallback. */
  const resolveScan = useCallback(async (code: string): Promise<ScanResult> => {
    const offline = offlineModeRef.current || !navigator.onLine || !isSupabaseConfigured;
    const itemId = parseItemUrl(code);

    if (itemId) {
      // A Scanly label QR: open that item (if it is in this user's store)
      if (!offline) {
        const res = await fetchProduct(itemId, isAdminRef.current);
        if (res.ok) {
          if (!res.data) return { kind: "message", message: "That item isn't in your store." };
          void upsertCached(res.data);
          return { kind: "navigate", productId: itemId };
        }
        if (!res.network) return { kind: "message", message: res.error };
      }
      // Offline: the item page may not be cached by the browser, so show the cached card instead
      const cached = await getCachedProduct(itemId);
      if (cached) return { kind: "card", product: cached, fromCache: true };
      return { kind: "message", message: "That item isn't in your offline copy. Go online or refresh the offline cache in Settings." };
    }

    // A normal retail barcode (EAN/UPC/Code 128…)
    if (!offline) {
      const res = await fetchProductByBarcode(code);
      if (res.ok) {
        if (!res.data) return { kind: "unknown-barcode", code };
        const [product] = await applyQueue([res.data]);
        void upsertCached(res.data);
        return { kind: "card", product };
      }
      if (!res.network) return { kind: "message", message: res.error };
    }
    const cached = await findCachedByBarcode(code);
    if (cached) return { kind: "card", product: cached, fromCache: true };
    return offline && isSupabaseConfigured
      ? { kind: "message", message: `"${code.slice(0, 40)}" isn't in the offline copy. Go online or refresh the offline cache in Settings.` }
      : { kind: "unknown-barcode", code };
  }, []);

  const handleBarcode = useCallback(
    async (decodedText: string) => {
      const code = decodedText.trim();
      if (!code || code.length > MAX_BARCODE_LENGTH) return;
      // Ignore scans while a card is open or another lookup is still running
      if (cardOpenRef.current || lookupBusyRef.current) return;
      if (lastScannedRef.current === code) return;

      lastScannedRef.current = code;
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        lastScannedRef.current = null;
      }, DEBOUNCE_MS);

      lookupBusyRef.current = true;
      try {
        const result = await resolveScan(code);
        if (!mountedRef.current) return;

        if (result.kind === "message") {
          toast.error(result.message);
          return;
        }
        if (result.kind === "unknown-barcode") {
          if (isAdminRef.current) {
            cardOpenRef.current = true;
            setUnknownCode(code);
          } else {
            toast.error(`No product found for barcode "${code.slice(0, 40)}". Ask an admin to add it.`);
          }
          return;
        }

        setShowSuccess(true);
        if (successTimer.current) clearTimeout(successTimer.current);
        successTimer.current = setTimeout(() => setShowSuccess(false), 1200);

        if (result.kind === "navigate") {
          cardOpenRef.current = true; // stop further scans while we leave
          setTimeout(() => router.push(`/items/${result.productId}`), 700);
          return;
        }
        if (result.fromCache) toast.info("Showing offline copy", { description: "Changes will sync when you're back online." });
        setScannedItem(result.product);
      } catch {
        if (mountedRef.current) toast.error("Something went wrong while looking up that code.");
      } finally {
        lookupBusyRef.current = false;
      }
    },
    [resolveScan, router, setScannedItem, setUnknownCode]
  );

  // The camera callback must not change identity, so route it through a ref
  const handleBarcodeRef = useRef(handleBarcode);
  handleBarcodeRef.current = handleBarcode;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      if (successTimer.current) clearTimeout(successTimer.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setCameraError(null);
    setIsStarted(false);

    if (typeof window !== "undefined" && !window.isSecureContext) {
      setCameraError(
        "Camera access needs a secure connection. Open Scanly over HTTPS (or localhost)."
      );
      return;
    }

    const scanner = new Html5Qrcode(SCANNER_ID, {
      formatsToSupport: SUPPORTED_FORMATS,
      verbose: false,
    });
    const previousTeardown = teardownChain;

    const startPromise = (async () => {
      try {
        await previousTeardown;
        if (cancelled) return;

        const devices = await Html5Qrcode.getCameras();
        if (cancelled) return;
        if (!devices || devices.length === 0) {
          setCameraError("No camera found on this device.");
          return;
        }

        const camera =
          devices.find((d) => {
            const label = d.label.toLowerCase();
            return label.includes("back") || label.includes("rear") || label.includes("environment");
          }) || devices[devices.length - 1];

        await scanner.start(
          camera.id,
          {
            fps: SCAN_FPS,
            // Scan region follows the on-screen frame but never exceeds the camera view
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
              width: Math.max(50, Math.min(FRAME_W, Math.floor(viewfinderWidth * 0.9))),
              height: Math.max(50, Math.min(FRAME_H, Math.floor(viewfinderHeight * 0.7))),
            }),
            aspectRatio: 1.7, // landscape-ish to fill a phone screen naturally
          },
          (text) => {
            void handleBarcodeRef.current(text);
          },
          undefined
        );
        if (!cancelled) setIsStarted(true);
      } catch (err) {
        if (cancelled) return;
        const msg = describeCameraError(err);
        setCameraError(msg);
        toast.error("Could not start camera: " + msg);
      }
    })();

    return () => {
      cancelled = true;
      teardownChain = (async () => {
        await startPromise; // never stop a scanner that is still starting
        try {
          if (scanner.isScanning) await scanner.stop();
          scanner.clear();
        } catch {
          /* already stopped */
        }
      })();
    };
  }, [attempt]);

  return (
    <div className="relative flex h-full flex-col items-center justify-center overflow-hidden bg-background">
      <div className="relative w-full flex-1">
        <div id={SCANNER_ID} className="h-full w-full" />

        {!isStarted && !cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">Starting camera…</p>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background px-8 text-center">
            <CameraOff className="h-12 w-12 text-muted-foreground/40" />
            <p className="font-medium text-muted-foreground">Camera Error</p>
            <p className="text-sm text-muted-foreground/60">{cameraError}</p>
            <Button variant="outline" size="sm" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </Button>
          </div>
        )}

        {/* Scan frame (barcode or label QR) */}
        {isStarted && !scannedItem && !unknownCode && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative h-[260px] w-[300px] max-h-[70%] max-w-[90%]">
              {/* Corner markers — wide rectangle for barcodes */}
              {(["top-0 left-0", "top-0 right-0", "bottom-0 left-0", "bottom-0 right-0"] as const).map(
                (pos, i) => (
                  <div
                    key={i}
                    className={`absolute h-6 w-8 ${pos} border-white ${
                      i === 0 ? "border-t-2 border-l-2 rounded-tl-sm"
                      : i === 1 ? "border-t-2 border-r-2 rounded-tr-sm"
                      : i === 2 ? "border-b-2 border-l-2 rounded-bl-sm"
                      : "border-b-2 border-r-2 rounded-br-sm"
                    }`}
                  />
                )
              )}
              {/* Horizontal scan line animation */}
              <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/40" />
            </div>
          </div>
        )}

        <ScanSuccessAnimation show={showSuccess} />
        <ProductCardOverlay
          product={scannedItem}
          onClose={closeCards}
          onChanged={(p) => setScannedItemState(p)}
        />

        {unknownCode && (
          <div className="absolute inset-x-0 bottom-0 z-30 px-4 pb-6">
            <div className="rounded-xl border border-border bg-card p-5 text-center shadow-lg">
              <PackagePlus className="mx-auto h-8 w-8 text-primary" />
              <p className="mt-2 font-semibold">Not in your inventory</p>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{unknownCode.slice(0, 80)}</p>
              <div className="mt-4 flex gap-2">
                <Button variant="outline" className="flex-1" onClick={closeCards}>
                  Scan again
                </Button>
                <Button className="flex-1" onClick={() => router.push(`/?add=${encodeURIComponent(unknownCode)}`)}>
                  Add product with this barcode
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {isStarted && !scannedItem && !unknownCode && (
        <div className="px-6 py-4 text-center">
          <p className="text-sm text-muted-foreground">
            Align a barcode or label QR code within the frame
          </p>
        </div>
      )}
    </div>
  );
}
