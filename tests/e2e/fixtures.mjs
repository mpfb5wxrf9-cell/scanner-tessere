// Genera le immagini di prova: un video Y4M per la "fotocamera finta" di Chromium e alcuni PNG.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import * as full from "zxing-wasm/full";

const wasm = readFileSync(new URL("../../node_modules/zxing-wasm/dist/full/zxing_full.wasm", import.meta.url));
await full.prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) }, fireImmediately: true });

/** Disegna uno o più codici su un'immagine in scala di grigi W×H (Uint8Array). */
async function scene(W, H, items) {
  const g = new Uint8Array(W * H).fill(235);
  for (const { text, format, k, x, y, options } of items) {
    const s = (await full.writeBarcode(text, { format, options: options ?? "" })).symbol;
    const q = 10 * k; // margine bianco
    for (let yy = -q; yy < s.height * k + q; yy++) for (let xx = -q; xx < s.width * k + q; xx++) {
      const inside = yy >= 0 && xx >= 0 && yy < s.height * k && xx < s.width * k;
      const v = inside ? s.data[Math.floor(yy / k) * s.width + Math.floor(xx / k)] : 255;
      const px = x + xx, py = y + yy;
      if (px >= 0 && py >= 0 && px < W && py < H) g[py * W + px] = v;
    }
  }
  return g;
}

function y4m(W, H, gray, frames = 30) {
  const header = Buffer.from(`YUV4MPEG2 W${W} H${H} F30:1 Ip A1:1 C420jpeg\n`);
  const uv = Buffer.alloc((W / 2) * (H / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), Buffer.from(gray), uv]);
  return Buffer.concat([header, ...Array(frames).fill(frame)]);
}

/** Salva in PNG usando il codificatore del browser non disponibile qui: creiamo un PGM→PNG minimo. */
import { deflateSync } from "node:zlib";
function png(W, H, gray) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((W + 1) * H); for (let y = 0; y < H; y++) { raw[y * (W + 1)] = 0; Buffer.from(gray.buffer, y * W, W).copy(raw, y * (W + 1) + 1); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const out = process.argv[2];
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/ean13.y4m`, y4m(640, 480, await scene(640, 480, [{ text: "8001234567897", format: "EAN13", k: 3, x: 180, y: 160 }])));
writeFileSync(`${out}/qr-link.png`, png(400, 400, await scene(400, 400, [{ text: "https://example.com/prodotto?id=0042", format: "QRCode", k: 8, x: 60, y: 60 }])));
writeFileSync(`${out}/upca.png`, png(500, 300, await scene(500, 300, [{ text: "012345678905", format: "UPCA", k: 3, x: 80, y: 60 }])));
writeFileSync(`${out}/multi.png`, png(800, 400, await scene(800, 400, [
  { text: "0012abc", format: "DataMatrix", k: 8, x: 80, y: 100 },
  { text: "00123457", format: "EAN8", k: 3, x: 380, y: 120 },
])));
writeFileSync(`${out}/none.png`, png(300, 200, new Uint8Array(300 * 200).fill(200)));
console.log("fixture in", out);
