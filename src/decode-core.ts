import type { ReaderOptions, ReadInputBarcodeFormat, ReadResult } from "zxing-wasm/reader";
import { READ_FORMATS, type RawResult } from "./formats";

export type DecodeMode = "live" | "image";
type ReadFn = (image: ImageData, options: ReaderOptions) => Promise<ReadResult[]>;

export const LIVE_OPTIONS: ReaderOptions = {
  formats: [...READ_FORMATS],
  textMode: "Plain",        // contenuto esatto, nessuna riformattazione
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  maxNumberOfSymbols: 1,
};
export const IMAGE_OPTIONS: ReaderOptions = { ...LIVE_OPTIONS, maxNumberOfSymbols: 0 };
export const IMAGE_RETRY_OPTIONS: ReaderOptions = { ...IMAGE_OPTIONS, tryDenoise: true, binarizer: "GlobalHistogram" };

/** Decodifica un'immagine e restituisce i risultati validi (con lettura GS1 "umana" se serve). */
export async function decodeImage(read: ReadFn, image: ImageData, mode: DecodeMode): Promise<RawResult[]> {
  const base = mode === "live" ? LIVE_OPTIONS : IMAGE_OPTIONS;
  let found = await read(image, base);
  if (mode === "image" && !found.some((r) => r.isValid)) found = await read(image, IMAGE_RETRY_OPTIONS);
  const out: RawResult[] = [];
  for (const r of found) {
    if (!r.isValid) continue;
    let hri: string | undefined;
    if (r.contentType === "GS1") {
      // Solo per GS1: seconda passata per la lettura con le parentesi, es. (01)…(10)…
      const again = await read(image, { ...base, formats: [r.format as ReadInputBarcodeFormat], textMode: "HRI" });
      hri = again.find((x) => x.isValid)?.text;
    }
    out.push({ text: r.text, format: r.format, symbology: r.symbology, contentType: r.contentType, extra: r.extra, hri });
  }
  return out;
}
