import { describe, expect, it } from "vitest";
import { toCsv, csvFileName } from "../src/csv";
import { filterEntries, type HistoryEntry } from "../src/history";

const e = (p: Partial<HistoryEntry>): HistoryEntry => ({
  id: 1, at: new Date(2026, 11, 13, 9, 5, 7).getTime(), source: "camera",
  value: "", format: "EAN13", typeLabel: "EAN-13", extras: [], isGs1: false, ...p,
});

describe("CSV", () => {
  const csv = toCsv([
    e({ value: "0012345678905" }),
    e({ value: "8001234567897", product: { status: "found", name: 'Biscotti "Buoni"', brand: "Marca" } }),
    e({ value: "Ciao; mondo", typeLabel: "QR Code", source: "image" }),
    e({ value: "=HYPERLINK(\"x\")", typeLabel: "QR Code" }),
  ]);
  const lines = csv.slice(1).split("\r\n");
  it("BOM e intestazione con ;", () => {
    expect(csv.startsWith("﻿")).toBe(true);
    expect(lines[0]).toBe('"Data";"Ora";"Tipo";"Codice";"Prodotto";"Marca";"Origine"');
  });
  it("codici numerici protetti: zeri iniziali conservati", () => {
    expect(lines[1]).toBe('"13/12/2026";"09:05:07";"EAN-13";"=""0012345678905""";"";"";"Fotocamera"');
  });
  it("virgolette e separatori nel testo", () => {
    expect(lines[2]).toContain('"Biscotti ""Buoni"""');
    expect(lines[3]).toContain('"Ciao; mondo"');
    expect(lines[3]).toContain('"Immagine"');
  });
  it("nessuna formula eseguibile", () => {
    expect(lines[4]).toContain('"=""=HYPERLINK(""""x"""")"""');
  });
  it("nome file", () => expect(csvFileName(new Date(2026, 0, 5))).toBe("scansioni-2026-01-05.csv"));
});

describe("ricerca cronologia", () => {
  const list = [
    e({ id: 1, value: "8001234567897", product: { status: "found", name: "Pasta di semola" } }),
    e({ id: 2, value: "012345678905", typeLabel: "UPC-A", extras: [{ label: "Equivalente EAN-13", value: "0012345678905" }] }),
    e({ id: 3, value: "https://esempio.it", typeLabel: "QR Code" }),
  ];
  it("per codice parziale", () => expect(filterEntries(list, "80012").map((x) => x.id)).toEqual([1]));
  it("per nome prodotto, senza maiuscole", () => expect(filterEntries(list, "PASTA").map((x) => x.id)).toEqual([1]));
  it("per forma equivalente", () => expect(filterEntries(list, "0012345678905").map((x) => x.id)).toEqual([2]));
  it("per tipo", () => expect(filterEntries(list, "qr").map((x) => x.id)).toEqual([3]));
  it("vuota = tutto", () => expect(filterEntries(list, "  ").length).toBe(3));
});
