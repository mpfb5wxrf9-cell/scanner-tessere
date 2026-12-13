import { describe, expect, it } from "vitest";
import { lookupCandidates, lookupProduct } from "../src/product";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("lookupCandidates", () => {
  it("EAN-13", () => expect(lookupCandidates("8001234567897", "8001234567897")).toEqual(["8001234567897"]));
  it("UPC-A", () => expect(lookupCandidates("0012345678905", "012345678905")).toEqual(["0012345678905", "012345678905"]));
  it("UPC-E", () => expect(lookupCandidates("0012345000065", "01234565")).toEqual(["0012345000065", "012345000065", "01234565"]));
});

describe("lookupProduct", () => {
  it("prodotto trovato: preferisce il nome italiano", async () => {
    const urls: string[] = [];
    const r = await lookupProduct("8001234567897", "8001234567897", async (u) => {
      urls.push(u);
      return json(200, { status: 1, code: "8001234567897", product: { code: "8001234567897", product_name: "Pasta", product_name_it: "Pasta di semola", brands: "Marca A, Marca B", quantity: "500 g", image_front_small_url: "https://images.openfoodfacts.org/x.jpg" } });
    });
    expect(urls[0]).toContain("/api/v2/product/8001234567897?fields=");
    expect(r).toEqual({ kind: "found", info: { status: "found", name: "Pasta di semola", brand: "Marca A", quantity: "500 g", image: "https://images.openfoodfacts.org/x.jpg", url: "https://world.openfoodfacts.org/product/8001234567897" } });
  });
  it("non trovato (404 e status 0) dopo aver provato le forme alternative", async () => {
    let calls = 0;
    const r = await lookupProduct("0012345678905", "012345678905", async () => (++calls === 1 ? json(404, { status: 0, status_verbose: "product not found" }) : json(200, { status: 0 })));
    expect(calls).toBe(2);
    expect(r).toEqual({ kind: "notfound", info: { status: "notfound" } });
  });
  it("UPC-A trovato alla seconda forma", async () => {
    const r = await lookupProduct("0012345678905", "012345678905", async (u) => (u.includes("/0012345678905") ? json(404, {}) : json(200, { status: 1, product: { product_name: "Soda" } })));
    expect(r.kind).toBe("found");
  });
  it("errore di rete", async () => {
    const r = await lookupProduct("8001234567897", "8001234567897", async () => { throw new TypeError("Failed to fetch"); });
    expect(r.kind).toBe("error");
  });
  it("errore del server", async () => {
    const r = await lookupProduct("8001234567897", "8001234567897", async () => new Response("x", { status: 503 }));
    expect(r.kind).toBe("error");
  });
  it("immagini non https ignorate, nome mancante gestito", async () => {
    const r = await lookupProduct("8001234567897", "8001234567897", async () => json(200, { status: 1, product: { image_url: "http://x/y.jpg" } }));
    expect(r).toMatchObject({ kind: "found", info: { name: "Prodotto senza nome", image: undefined } });
  });
});
