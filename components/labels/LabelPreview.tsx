"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PrintPortal } from "@/components/labels/PrintPortal";
import { downloadLabelPng, renderLabelDataUrl } from "@/lib/labels";
import { appBaseUrl, isLocalBaseUrl } from "@/lib/item-url";
import type { Product } from "@/types/inventory";

/** The label shown on the item page, with Print (50x30 mm) and Download PNG. */
export function LabelPreview({ product }: { product: Product }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { product_id, product_name, unit_price, sku, barcode } = product;

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setFailed(false);
    renderLabelDataUrl({ product_id, product_name, unit_price, sku, barcode })
      .then((url) => !cancelled && setSrc(url))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [product_id, product_name, unit_price, sku, barcode]);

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
      {isLocalBaseUrl() && (
        <p className="text-xs text-amber-400">
          This label points to {appBaseUrl() || "localhost"}, which other devices can&apos;t open. Set NEXT_PUBLIC_APP_URL to your real address before printing.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={!src} onClick={() => window.print()}>
          <Printer className="mr-1.5 h-4 w-4" /> Print
        </Button>
        <Button
          variant="outline"
          disabled={!src}
          onClick={() => downloadLabelPng(product).catch(() => toast.error("Couldn't download the label."))}
        >
          <Download className="mr-1.5 h-4 w-4" /> Download PNG
        </Button>
      </div>
      {src && <PrintPortal layout="single" images={[src]} />}
    </div>
  );
}
