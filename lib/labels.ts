import JsBarcode from "jsbarcode";
import { checkBarcode } from "@/lib/barcodes";
import { formatPeso } from "@/lib/utils";
import type { Product } from "@/types/inventory";

/**
 * One label is 5:3 (50 x 30 mm single label; the same ratio fits 3 x 7 on A4) drawn at 24 px/mm
 * (about 600 dpi), so it stays sharp when printed or downloaded.
 */
export const LABEL_W = 1200;
export const LABEL_H = 720;

type LabelProduct = Pick<Product, "product_name" | "unit_price" | "sku" | "barcode">;

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else {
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
  return out.map((l) => {
    let t = l;
    while (t.length > 1 && ctx.measureText(t).width > maxWidth) t = t.slice(0, -1);
    return t;
  });
}

/**
 * Draw the barcode with the widest whole-pixel bar width that fits. Whole pixels and no resizing
 * keep every bar edge crisp (no grey anti-aliased edges), which is what scanners need.
 */
function drawBarcode(value: string, format: string, maxWidth: number): HTMLCanvasElement {
  for (let bar = 8; bar >= 1; bar--) {
    const canvas = document.createElement("canvas");
    JsBarcode(canvas, value, {
      format,
      width: bar,
      height: 230,
      displayValue: true,
      fontSize: 64,
      font: "sans-serif",
      textMargin: 10,
      margin: 0,
      background: "#ffffff",
      lineColor: "#000000",
    });
    if (canvas.width <= maxWidth || bar === 1) return canvas;
  }
  throw new Error("unreachable");
}

/** Barcode-only label: name, price, SKU, then a large centred barcode with its number underneath. */
export function renderLabelCanvas(product: LabelProduct): HTMLCanvasElement {
  const check = checkBarcode(product.barcode);
  if (!check.printable) throw new Error("This item has no barcode that can be printed.");

  const canvas = document.createElement("canvas");
  canvas.width = LABEL_W;
  canvas.height = LABEL_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas isn't available in this browser.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, LABEL_W, LABEL_H);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";
  ctx.textAlign = "center";
  const cx = LABEL_W / 2;

  ctx.font = `bold 66px ${FONT}`;
  const lines = wrapLines(ctx, product.product_name, LABEL_W - 100, 2);
  let y = 28;
  for (const line of lines) {
    ctx.fillText(line, cx, y);
    y += 74;
  }

  ctx.font = `bold 72px ${FONT}`;
  const price = formatPeso(product.unit_price);
  ctx.fillText(price, cx, y + 4);
  y += 84;

  if (product.sku) {
    ctx.font = `38px ${FONT}`;
    ctx.fillStyle = "#222222";
    ctx.fillText(`SKU: ${product.sku}`, cx, y);
  }

  // 12 modules of white space either side (the barcode quiet zone)
  const bc = drawBarcode(product.barcode.trim(), check.format, LABEL_W - 120);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bc, Math.round((LABEL_W - bc.width) / 2), LABEL_H - bc.height - 26);
  return canvas;
}

export function renderLabelDataUrl(product: LabelProduct): string {
  return renderLabelCanvas(product).toDataURL("image/png");
}

/** Download the label as a PNG file. */
export async function downloadLabelPng(product: LabelProduct) {
  const canvas = renderLabelCanvas(product);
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
