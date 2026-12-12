"use client";

import { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { checkBarcode } from "@/lib/barcodes";
import { cn } from "@/lib/utils";

interface BarcodeViewProps {
  value: string;
  className?: string;
  testId?: string;
}

/** The barcode as a crisp SVG (EAN-13/UPC/EAN-8 when valid, otherwise Code 128) with its number underneath. */
export function BarcodeView({ value, className, testId }: BarcodeViewProps) {
  const ref = useRef<SVGSVGElement>(null);
  const [failed, setFailed] = useState(false);
  const check = checkBarcode(value);
  const trimmed = value.trim();

  useEffect(() => {
    setFailed(false);
    if (!ref.current || !check.printable) return;
    try {
      JsBarcode(ref.current, trimmed, {
        format: check.format,
        width: 2,
        height: 80,
        displayValue: true,
        fontSize: 18,
        margin: 12,
        background: "#ffffff",
        lineColor: "#000000",
      });
    } catch {
      setFailed(true);
    }
  }, [trimmed, check.printable, check.format]);

  return (
    <div data-testid={testId} className={cn("flex min-h-[110px] items-center justify-center overflow-hidden rounded-lg bg-white p-2", className)}>
      {check.printable && !failed ? (
        <svg ref={ref} role="img" aria-label={`Scannable code ${trimmed}`} className="h-auto max-h-36 w-full max-w-sm" />
      ) : (
        <p className="px-3 text-center text-xs text-neutral-600">{trimmed ? "This value can't be drawn as a barcode." : "Type a barcode to see a preview."}</p>
      )}
    </div>
  );
}
