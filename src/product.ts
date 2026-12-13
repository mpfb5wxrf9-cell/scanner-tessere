import type { ProductInfo } from "./history";

const API = "https://world.openfoodfacts.org/api/v2/product/";
const FIELDS = [
  "code", "product_name", "product_name_it", "generic_name", "generic_name_it",
  "brands", "quantity", "image_front_small_url", "image_front_url", "image_url",
].join(",");
const TIMEOUT_MS = 9000;

export type LookupOutcome =
  | { kind: "found"; info: ProductInfo }
  | { kind: "notfound"; info: ProductInfo }
  | { kind: "offline" | "error"; message: string };

/** Codici da provare, in ordine: GTIN-13, poi le forme alternative per UPC-A/UPC-E. */
export function lookupCandidates(gtin: string, shown: string): string[] {
  const c = [gtin];
  if (/^0\d{12}$/.test(gtin)) c.push(gtin.slice(1));  // UPC-A a 12 cifre
  if (shown !== gtin) c.push(shown);                  // es. UPC-E a 8 cifre
  return [...new Set(c)].filter((x) => /^\d{8,14}$/.test(x));
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

async function fetchOne(code: string, fetchFn: Fetch): Promise<ProductInfo | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(`${API}${encodeURIComponent(code)}?fields=${FIELDS}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = (await res.json()) as { status?: number; product?: Record<string, unknown> };
    if (data.status !== 1 || !data.product) return null;
    const p = data.product;
    const name = str(p.product_name_it) ?? str(p.product_name) ?? str(p.generic_name_it) ?? str(p.generic_name);
    const brand = str(p.brands)?.split(",")[0]?.trim();
    const image = [p.image_front_small_url, p.image_front_url, p.image_url].map(str).find((u) => u?.startsWith("https://"));
    return {
      status: "found",
      name: name ?? "Prodotto senza nome",
      brand,
      quantity: str(p.quantity),
      image,
      url: `https://world.openfoodfacts.org/product/${encodeURIComponent(str(p.code) ?? code)}`,
    };
  } finally {
    clearTimeout(t);
  }
}

/** Cerca il prodotto su Open Food Facts. Non lancia mai eccezioni. */
export async function lookupProduct(gtin: string, shown: string, fetchFn: Fetch = fetch.bind(globalThis)): Promise<LookupOutcome> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { kind: "offline", message: "Sei offline: impossibile cercare il prodotto." };
  }
  try {
    for (const code of lookupCandidates(gtin, shown)) {
      const info = await fetchOne(code, fetchFn);
      if (info) return { kind: "found", info };
    }
    return { kind: "notfound", info: { status: "notfound" } };
  } catch (e) {
    const aborted = (e as { name?: string })?.name === "AbortError";
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { kind: "offline", message: "Sei offline: impossibile cercare il prodotto." };
    }
    return { kind: "error", message: aborted ? "Open Food Facts non risponde." : "Ricerca del prodotto non riuscita." };
  }
}
