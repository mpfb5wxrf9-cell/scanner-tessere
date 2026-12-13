import type { DecodeMode, DecodeRequest, DecodeResponse } from "./decoder.worker";
import type { RawResult } from "./formats";

/** Interfaccia a promesse verso il worker di decodifica. */
export class Decoder {
  private worker = new Worker(new URL("./decoder.worker.ts", import.meta.url), { type: "module" });
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: RawResult[]) => void; reject: (e: Error) => void }>();

  constructor() {
    this.worker.onmessage = (ev: MessageEvent<DecodeResponse>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.ok) p.resolve(ev.data.results);
      else p.reject(new Error(ev.data.error));
    };
    this.worker.onerror = (ev) => {
      for (const p of this.pending.values()) p.reject(new Error(ev.message || "Errore del decodificatore"));
      this.pending.clear();
    };
  }

  decode(image: ImageData, mode: DecodeMode): Promise<RawResult[]> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const msg: DecodeRequest = { id, mode, image };
      this.worker.postMessage(msg, [image.data.buffer]);
    });
  }
}
