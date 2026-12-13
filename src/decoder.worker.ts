/// <reference lib="webworker" />
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
// Il file .wasm viene incluso nel build (niente CDN): così la decodifica funziona offline.
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import { decodeImage, type DecodeMode } from "./decode-core";
import type { RawResult } from "./formats";

export type { DecodeMode };
export interface DecodeRequest { id: number; mode: DecodeMode; image: ImageData }
export type DecodeResponse =
  | { id: number; ok: true; results: RawResult[]; ms: number }
  | { id: number; ok: false; error: string };

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path),
  },
  fireImmediately: true,
}).catch((e: unknown) => console.error("zxing init", e));

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (ev: MessageEvent<DecodeRequest>) => {
  const { id, mode, image } = ev.data;
  const t0 = performance.now();
  try {
    const results = await decodeImage(readBarcodes, image, mode);
    scope.postMessage({ id, ok: true, results, ms: performance.now() - t0 } satisfies DecodeResponse);
  } catch (e) {
    scope.postMessage({ id, ok: false, error: String(e) } satisfies DecodeResponse);
  }
};
