/** Barcode helpers: check digits, format detection and internal EAN-13 generation. */

const DIGITS = /^\d+$/;

/** GS1 check digit for the first n-1 digits of an EAN/UPC code (n = 8, 12 or 13). */
export function gs1CheckDigit(body: string): number {
  let sum = 0;
  // Weights alternate 3,1,3,1… starting from the digit next to the check digit.
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheckDigit(code: string, length: number): boolean {
  return code.length === length && DIGITS.test(code) && gs1CheckDigit(code.slice(0, -1)) === Number(code.slice(-1));
}

export const isValidEan13 = (c: string) => hasValidCheckDigit(c, 13);
export const isValidUpcA = (c: string) => hasValidCheckDigit(c, 12);
export const isValidEan8 = (c: string) => hasValidCheckDigit(c, 8);

export type LinearFormat = "EAN13" | "UPC" | "EAN8" | "CODE128";

/** Which 1D symbology to print for a stored barcode value. */
export function linearFormat(value: string): LinearFormat {
  if (isValidEan13(value)) return "EAN13";
  if (isValidUpcA(value)) return "UPC";
  if (isValidEan8(value)) return "EAN8";
  return "CODE128";
}

function randomDigits(n: number): string {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => String(b % 10)).join("");
}

/**
 * Unique internal EAN-13 in the GS1 "internal use" range (prefix 200-299), so it can never
 * collide with a manufacturer barcode. `taken` holds the barcodes already used in the store.
 */
export function generateInternalEan13(taken: Iterable<string> = []): string {
  const used = new Set(taken);
  for (let attempt = 0; attempt < 50; attempt++) {
    const body = "2" + randomDigits(11);
    const code = body + gs1CheckDigit(body);
    if (!used.has(code)) return code;
  }
  throw new Error("Couldn't generate a unique barcode. Try again.");
}

export interface BarcodeCheck {
  /** False when the value can't be drawn as a barcode at all. */
  printable: boolean;
  format: LinearFormat;
  /** Short message for the admin form, or null when the value is fine. */
  warning: string | null;
}

/** Can this value be drawn as EAN-13, UPC-A, EAN-8 or Code 128, and is anything suspicious about it? */
export function checkBarcode(raw: string): BarcodeCheck {
  const value = raw.trim();
  if (!value) return { printable: false, format: "CODE128", warning: null };
  if (!/^[\x20-\x7e]+$/.test(value)) {
    return {
      printable: false,
      format: "CODE128",
      warning: "This value has characters that can't be printed as a barcode. Use letters, numbers and common symbols only.",
    };
  }
  const format = linearFormat(value);
  if (format === "CODE128" && /^\d{13}$/.test(value))
    return { printable: true, format, warning: "13 digits, but the EAN-13 check digit is wrong. It will print as Code 128, which may not match the manufacturer's barcode." };
  if (format === "CODE128" && /^\d{12}$/.test(value))
    return { printable: true, format, warning: "12 digits, but the UPC check digit is wrong. It will print as Code 128, which may not match the manufacturer's barcode." };
  return { printable: true, format, warning: null };
}
