/** Label QR codes contain a URL to the item page: <base>/items/<product_id>. */

const ITEM_PATH = /^\/items\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

/** NEXT_PUBLIC_APP_URL if set, otherwise the origin the app is currently open on. */
export function appBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  return typeof window !== "undefined" ? window.location.origin : "";
}

export function buildItemUrl(productId: string): string {
  return `${appBaseUrl()}/items/${productId}`;
}

/** True when labels would point at a address that other devices can't reach. */
export function isLocalBaseUrl(base = appBaseUrl()): boolean {
  try {
    const host = new URL(base).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host.endsWith(".local");
  } catch {
    return true;
  }
}

function sameHost(a: string, b: string): boolean {
  try {
    return new URL(a).host.toLowerCase() === new URL(b).host.toLowerCase();
  } catch {
    return false;
  }
}

/** If `text` is a Scanly item URL for this app, return the product id; otherwise null. */
export function parseItemUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const match = ITEM_PATH.exec(url.pathname);
  if (!match) return null;
  const origins = [appBaseUrl(), typeof window !== "undefined" ? window.location.origin : ""];
  if (!origins.some((o) => o && sameHost(o, url.origin))) return null;
  return match[1].toLowerCase();
}
