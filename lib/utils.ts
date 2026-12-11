import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Format a number as Philippine pesos, e.g. 1299 -> "₱1,299.00". Safe against null/NaN. */
export function formatPeso(value: number | null | undefined, digits = 2): string {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `₱${n.toLocaleString("en-PH", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}
