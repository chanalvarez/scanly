"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Printer, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PrintPortal } from "@/components/labels/PrintPortal";
import { checkBarcode, generateInternalEan13 } from "@/lib/barcodes";
import { setProductBarcode } from "@/lib/db";
import { downloadLabelPng, renderLabelDataUrl } from "@/lib/labels";
import { useSession } from "@/lib/auth";
import type { Product } from "@/types/inventory";

interface LabelPreviewProps {
  product: Product;
  /** Barcodes already used in the store, so a generated one is unique. */
  takenBarcodes?: string[];
  onBarcodeSaved?: (product: Product) => void;
}

/** The barcode-only label shown on the item page, with Print (50x30 mm) and Download PNG. */
export function LabelPreview({ product, takenBarcodes = [], onBarcodeSaved }: LabelPreviewProps) {
  const { isAdmin } = useSession();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [generating, setGenerating] = useState(false);
  const { product_name, unit_price, sku, barcode } = product;
  const printable = checkBarcode(barcode).printable;

  useEffect(() => {
    setSrc(null);
    setFailed(false);
    if (!printable) return;
    // Wait for the page fonts so the label text is drawn with them
    let cancelled = false;
    (document.fonts?.ready ?? Promise.resolve())
      .then(() => {
        if (!cancelled) setSrc(renderLabelDataUrl({ product_name, unit_price, sku, barcode }));
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [product_name, unit_price, sku, barcode, printable]);

  const generate = async () => {
    if (!navigator.onLine) return toast.error("You're offline. Generating a barcode needs an internet connection.");
    setGenerating(true);
    try {
      const code = generateInternalEan13(takenBarcodes);
      const r = await setProductBarcode(product.product_id, code);
      if (!r.ok) return toast.error(r.error);
      toast.success("Barcode generated");
      onBarcodeSaved?.({ ...product, barcode: r.data.barcode });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't generate a barcode.");
    } finally {
      setGenerating(false);
    }
  };

  if (!printable) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-4 text-center">
        <p className="text-sm font-medium">This item has no barcode, so there is no label to print.</p>
        {isAdmin ? (
          <Button onClick={generate} disabled={generating}>
            {generating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1.5 h-4 w-4" />} Generate barcode
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">Ask an admin to generate one.</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex aspect-[5/3] items-center justify-center overflow-hidden rounded-lg border border-border bg-white">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={`Label for ${product_name}`} className="h-full w-full object-contain" />
        ) : failed ? (
          <p className="px-4 text-center text-sm text-neutral-600">Couldn&apos;t draw the label for this barcode.</p>
        ) : (
          <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={!src} onClick={() => window.print()}>
          <Printer className="mr-1.5 h-4 w-4" /> Print
        </Button>
        <Button variant="outline" disabled={!src} onClick={() => downloadLabelPng(product).catch(() => toast.error("Couldn't download the label."))}>
          <Download className="mr-1.5 h-4 w-4" /> Download PNG
        </Button>
      </div>
      {src && <PrintPortal layout="single" images={[src]} />}
    </div>
  );
}
