import QRCode from "qrcode";
import JsBarcode from "jsbarcode";
import { linearFormat } from "@/lib/barcodes";
import { buildItemUrl } from "@/lib/item-url";
import { formatPeso } from "@/lib/utils";
import type { Product } from "@/types/inventory";

/** One label = 5:3 (50x30 mm single label, and the same ratio fits 3x7 on A4). 15 px per mm. */
export const LABEL_W = 750;
export const LABEL_H = 450;

type LabelProduct = Pick<Product, "product_id" | "product_name" | "unit_price" | "sku" | "barcode">;

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  let out = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    let last = out[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + "…").width > maxWidth) last = last.slice(0, -1);
    out = [...out.slice(0, maxLines - 1), last + "…"];
  }
  // A single very long word can still overflow: trim it
  return out.map((l) => {
    let t = l;
    while (t.length > 1 && ctx.measureText(t).width > maxWidth) t = t.slice(0, -1);
    return t;
  });
}

/** Draws the label: product name, price, SKU, QR (opens the item) and the linear barcode. */
export async function renderLabelCanvas(product: LabelProduct): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = LABEL_W;
  canvas.height = LABEL_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas isn't available in this browser.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, LABEL_W, LABEL_H);

  // QR with error correction M and a 4-module quiet zone, black on white
  const qrSize = 340;
  const qr = document.createElement("canvas");
  await QRCode.toCanvas(qr, buildItemUrl(product.product_id), {
    errorCorrectionLevel: "M",
    margin: 4,
    width: qrSize,
    color: { dark: "#000000", light: "#ffffff" },
  });
  ctx.drawImage(qr, 10, (LABEL_H - qrSize) / 2, qrSize, qrSize);

  const x = 365;
  const w = LABEL_W - x - 20;
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";

  ctx.font = "bold 36px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  const lines = wrapLines(ctx, product.product_name, w, 2);
  let y = 22;
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += 42;
  }

  ctx.font = "bold 50px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(formatPeso(product.unit_price), x, y + 6);
  y += 66;

  if (product.sku) {
    ctx.font = "26px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.fillStyle = "#333333";
    ctx.fillText(`SKU: ${product.sku}`, x, y + 2);
  }

  // Linear barcode with human-readable digits
  const format = linearFormat(product.barcode);
  const bc = document.createElement("canvas");
  JsBarcode(bc, product.barcode, {
    format,
    width: format === "CODE128" ? 2 : 3,
    height: 78,
    displayValue: true,
    fontSize: 24,
    textMargin: 4,
    margin: 12,
    background: "#ffffff",
    lineColor: "#000000",
  });
  const scale = Math.min(1, w / bc.width);
  const bw = bc.width * scale;
  const bh = bc.height * scale;
  ctx.drawImage(bc, x, LABEL_H - bh - 14, bw, bh);

  return canvas;
}

export async function renderLabelDataUrl(product: LabelProduct): Promise<string> {
  return (await renderLabelCanvas(product)).toDataURL("image/png");
}

/** Download the label as a PNG file. */
export async function downloadLabelPng(product: LabelProduct) {
  const canvas = await renderLabelCanvas(product);
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Couldn't create the image.");
  const a = document.createElement("a");
  const safe = (product.sku || product.product_name).replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 40) || "label";
  a.href = URL.createObjectURL(blob);
  a.download = `label-${safe}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
