/**
 * Test di integrazione: genera codici veri con lo scrittore di zxing-wasm
 * e li rilegge con le stesse opzioni dell'app. Verifica che il valore mostrato
 * sia identico a quello codificato (zeri iniziali compresi).
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import * as full from "zxing-wasm/full";
import { decodeImage } from "../src/decode-core";
import { normalize } from "../src/formats";

beforeAll(async () => {
  const wasm = readFileSync(new URL("../node_modules/zxing-wasm/dist/full/zxing_full.wasm", import.meta.url));
  await full.prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer }, fireImmediately: true });
});

/** Genera il codice e lo inserisce in un'immagine più grande, con margine bianco (come una foto ritagliata). */
async function render(text: string, format: string, options = ""): Promise<ImageData> {
  const w = await full.writeBarcode(text, { format: format as full.WriterOptions["format"], options });
  const s = w.symbol!; // un pixel per modulo: lo ingrandiamo di k volte
  const k = 4, pad = 40, W = s.width * k + pad * 2, H = Math.max(s.height * k, 1) + pad * 2;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < s.height * k; y++) for (let x = 0; x < s.width * k; x++) {
    const v = s.data[Math.floor(y / k) * s.width + Math.floor(x / k)], i = ((y + pad) * W + x + pad) * 4;
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  return { data, width: W, height: H, colorSpace: "srgb" } as ImageData;
}

const CASES: [string, string, string, string, string?][] = [
  // formato scritto, testo codificato, valore atteso, etichetta attesa, opzioni scrittore
  ["EAN13", "8001234567897", "8001234567897", "EAN-13"],
  ["EAN13", "0012345678905", "012345678905", "UPC-A"],
  ["EAN8", "00123457", "00123457", "EAN-8"],
  ["UPCA", "012345678905", "012345678905", "UPC-A"],
  ["UPCE", "01234565", "01234565", "UPC-E"],
  ["Code39", "00ABC-123", "00ABC-123", "Code 39"],
  ["Code93", "0042XY", "0042XY", "Code 93"],
  ["Code128", "000123abc", "000123abc", "Code 128"],
  ["ITF", "00123456", "00123456", "ITF"],
  ["Codabar", "A0012345B", "A0012345B", "Codabar"],
  ["DataBar", "0100012345678905", "0100012345678905", "GS1 DataBar"],
  ["DataBarLtd", "0100012345678905", "0100012345678905", "GS1 DataBar Limited"],
  ["DataBarExp", "(01)00012345678905(10)ABC", "010001234567890510ABC", "GS1 DataBar Expanded", "gs1"],
  ["Code128", "(01)00012345678905(10)ABC", "010001234567890510ABC", "GS1-128", "gs1"],
  ["QRCode", "0012 https://example.com/àè", "0012 https://example.com/àè", "QR Code"],
  ["MicroQRCode", "00123", "00123", "Micro QR"],
  ["DataMatrix", "0012abc", "0012abc", "Data Matrix"],
  ["Aztec", "0099xyz", "0099xyz", "Aztec"],
  ["PDF417", "00 PDF 417", "00 PDF 417", "PDF417"],
];

describe("decodifica reale di tutti i formati", () => {
  for (const [fmt, text, expected, label, opts] of CASES) {
    it(`${fmt} «${text}»`, async () => {
      const img = await render(text, fmt, opts);
      for (const mode of ["live", "image"] as const) {
        const res = (await decodeImage(full.readBarcodes, structuredClone(img), mode)).map(normalize);
        expect(res.length, `${mode}: nessun risultato`).toBeGreaterThan(0);
        expect(res[0].value).toBe(expected);
        expect(res[0].typeLabel).toBe(label);
      }
    });
  }

  it("GS1: fornisce anche la lettura con parentesi", async () => {
    const img = await render("(01)00012345678905(10)ABC", "DataBarExp", "gs1");
    const [r] = (await decodeImage(full.readBarcodes, img, "image")).map(normalize);
    expect(r.extras).toContainEqual({ label: "Lettura GS1", value: "(01)00012345678905(10)ABC" });
  });

  it("immagine con più codici: li trova tutti", async () => {
    const a = await render("0012abc", "DataMatrix");
    const b = await render("8001234567897", "EAN13");
    const W = a.width + b.width, H = Math.max(a.height, b.height);
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    const blit = (src: ImageData, ox: number) => { for (let y = 0; y < src.height; y++) data.set(src.data.subarray(y * src.width * 4, (y + 1) * src.width * 4), ((y * W) + ox) * 4); };
    blit(a, 0); blit(b, a.width);
    const res = await decodeImage(full.readBarcodes, { data, width: W, height: H } as ImageData, "image");
    expect(res.map((r) => r.text).sort()).toEqual(["0012abc", "8001234567897"]);
  });
});
