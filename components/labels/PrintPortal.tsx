"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export type LabelLayout = "single" | "a4";

interface PrintPortalProps {
  layout: LabelLayout;
  /** Pre-rendered label images (data URLs), one per label to print. */
  images: string[];
}

/**
 * Hidden on screen. When the user prints, everything else is hidden by the @media print rules in
 * globals.css and only this block is printed. Rendered straight under <body> so those rules apply.
 */
export function PrintPortal({ layout, images }: PrintPortalProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const page =
    layout === "single"
      ? "@page { size: 50mm 30mm; margin: 0; }"
      : "@page { size: A4; margin: 10mm; }";

  return createPortal(
    <div id="print-root" data-layout={layout}>
      <style>{page}</style>
      {images.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={src} alt="" className="print-label" />
      ))}
    </div>,
    document.body
  );
}
