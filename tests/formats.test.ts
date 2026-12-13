import { describe, expect, it } from "vitest";
import { normalize, visibleControlChars, type RawResult } from "../src/formats";
import { ReadFilter } from "../src/filter";
import { asLink } from "../src/link";

const raw = (p: Partial<RawResult>): RawResult => ({ text: "", format: "", symbology: "", contentType: "Text", extra: "", ...p });

describe("normalize", () => {
  it("EAN-13: valore invariato", () => {
    const r = normalize(raw({ text: "8001234567897", format: "EAN13", symbology: "EANUPC" }));
    expect(r.value).toBe("8001234567897");
    expect(r.typeLabel).toBe("EAN-13");
    expect(r.gtin).toBe("8001234567897");
  });
  it("EAN-13 che inizia con 0 = UPC-A a 12 cifre (zero iniziale conservato)", () => {
    const r = normalize(raw({ text: "0012345678905", format: "EAN13", symbology: "EANUPC" }));
    expect(r.value).toBe("012345678905");
    expect(r.typeLabel).toBe("UPC-A");
    expect(r.extras).toContainEqual({ label: "Equivalente EAN-13", value: "0012345678905" });
    expect(r.gtin).toBe("0012345678905");
  });
  it("UPC-E: mostra le 8 cifre originali", () => {
    const r = normalize(raw({ text: "0012345000065", format: "UPCE", symbology: "EANUPC", extra: '{"UPCE":"01234565"}' }));
    expect(r.value).toBe("01234565");
    expect(r.typeLabel).toBe("UPC-E");
    expect(r.gtin).toBe("0012345000065");
  });
  it("EAN-8 con zeri iniziali", () => {
    expect(normalize(raw({ text: "00123457", format: "EAN8", symbology: "EANUPC" })).value).toBe("00123457");
  });
  it("ISBN", () => {
    expect(normalize(raw({ text: "9788804668237", format: "EAN13", symbology: "EANUPC" })).typeLabel).toBe("EAN-13 (ISBN)");
  });
  it("GS1: valore grezzo + lettura con parentesi", () => {
    const r = normalize(raw({ text: "0100012345678905", format: "DataBarOmni", symbology: "DataBar", contentType: "GS1", hri: "(01)00012345678905" }));
    expect(r.value).toBe("0100012345678905");
    expect(r.typeLabel).toBe("GS1 DataBar");
    expect(r.extras).toContainEqual({ label: "Lettura GS1", value: "(01)00012345678905" });
    expect(r.gtin).toBeUndefined();
  });
  it("GS1-128", () => {
    expect(normalize(raw({ text: "0100012345678905", format: "Code128", symbology: "Code128", contentType: "GS1" })).typeLabel).toBe("GS1-128");
  });
  it("testo libero invariato (spazi compresi)", () => {
    const r = normalize(raw({ text: "  00 ciao\n", format: "QRCode", symbology: "QRCode" }));
    expect(r.value).toBe("  00 ciao\n");
    expect(r.typeLabel).toBe("QR Code");
  });
});

describe("visibleControlChars", () => {
  it("rende visibile il separatore GS", () => expect(visibleControlChars("01\x1d10")).toBe("01␝10"));
  it("lascia invariato il resto", () => expect(visibleControlChars("abc 123\n")).toBe("abc 123\n"));
});

describe("ReadFilter", () => {
  it("non rilegge lo stesso codice finché resta inquadrato", () => {
    const f = new ReadFilter(1500);
    expect(f.offer("EAN13", "1", 0)).toBe(true);
    expect(f.offer("EAN13", "1", 500)).toBe(false);
    expect(f.offer("EAN13", "1", 1900)).toBe(false); // visto 1400ms fa → ancora bloccato
    expect(f.offer("EAN13", "1", 5000)).toBe(true);  // sparito per più di 1.5s
  });
  it("accetta subito un codice diverso", () => {
    const f = new ReadFilter();
    expect(f.offer("EAN13", "1", 0)).toBe(true);
    expect(f.offer("EAN13", "2", 10)).toBe(true);
  });
  it("dopo la ripresa il codice appena letto resta bloccato", () => {
    const f = new ReadFilter(1500);
    expect(f.offer("QRCode", "x", 0)).toBe(true);
    f.resume(10_000);
    expect(f.offer("QRCode", "x", 10_100)).toBe(false);
  });
  it("formati deboli: servono due letture concordi", () => {
    const f = new ReadFilter();
    expect(f.offer("ITF", "1234", 0)).toBe(false);
    expect(f.offer("ITF", "1234", 100)).toBe(true);
    expect(f.offer("Codabar", "A1B", 200)).toBe(false);
    expect(f.offer("Codabar", "A2B", 300)).toBe(false);
  });
});

describe("asLink", () => {
  it("riconosce http/https", () => {
    expect(asLink("https://example.com/a?b=1")?.hostname).toBe("example.com");
    expect(asLink(" http://x.it ")?.protocol).toBe("http:");
  });
  it("rifiuta il resto", () => {
    expect(asLink("javascript:alert(1)")).toBeNull();
    expect(asLink("www.example.com")).toBeNull();
    expect(asLink("8001234567897")).toBeNull();
    expect(asLink("https://a b.com")).toBeNull();
  });
});
