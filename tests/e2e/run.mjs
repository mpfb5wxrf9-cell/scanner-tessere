// Test end-to-end nel browser (Chromium) con fotocamera finta.
// Uso: npm run build && npm run test:e2e
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const fx = process.env.FIXTURES || mkdtempSync(join(tmpdir(), "scanner-fx-"));
execFileSync("node", [new URL("./fixtures.mjs", import.meta.url).pathname, fx], { stdio: "inherit" });

const PORT = 4179;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
await new Promise((res) => server.stdout.on("data", (d) => String(d).includes(String(PORT)) && res()));
const URL_ = `http://localhost:${PORT}/`;

let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? "✓" : "✗"} ${msg}`); if (!cond) failures++; };

const browser = await chromium.launch({
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${fx}/ean13.y4m`],
});

try {
  // ---------------------------------------------------- 1. scansione dal vivo
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 }, permissions: ["camera", "clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(URL_);
  // Il permesso è già concesso: la fotocamera parte da sola.
  await page.waitForSelector("#result.open", { timeout: 15000 });
  check((await page.textContent("#resCode")) === "8001234567897", "dal vivo: codice EAN-13 mostrato esatto");
  check((await page.textContent("#resType")) === "EAN-13", "dal vivo: tipo EAN-13");
  await page.click("#copyBtn");
  check((await page.evaluate(() => navigator.clipboard.readText())) === "8001234567897", "Copia codice: appunti corretti");
  check(await page.isHidden("#openBtn"), "nessun pulsante Apri link per un EAN");
  await page.screenshot({ path: `${fx}/shot-result.png` });

  // nessuna doppia lettura: chiudo e il codice resta inquadrato
  await page.click("#againBtn");
  await page.waitForTimeout(2500);
  check(!(await page.isVisible("#result.open")), "nessuna doppia lettura dello stesso codice ancora inquadrato");
  await page.screenshot({ path: `${fx}/shot-live.png` });

  // ---------------------------------------------------- 2. immagine con link
  await page.setInputFiles("#fileInput", `${fx}/qr-link.png`);
  await page.waitForSelector("#result.open");
  check((await page.textContent("#resCode")) === "https://example.com/prodotto?id=0042", "da immagine: QR con link letto");
  check(await page.isVisible("#openBtn"), "pulsante Apri link visibile");
  await page.click("#openBtn");
  check((await page.textContent("#linkHost")) === "example.com", "conferma link: mostra il dominio");
  check((await page.textContent("#linkUrl")) === "https://example.com/prodotto?id=0042", "conferma link: mostra l'indirizzo completo");
  await page.screenshot({ path: `${fx}/shot-link.png` });
  const popupPromise = ctx.waitForEvent("page", { timeout: 3000 }).catch(() => null);
  await page.click("#linkDialog button[value=cancel]");
  check((await popupPromise) === null, "Annulla: il link non viene aperto");
  await page.click("#againBtn");

  // ---------------------------------------------------- 3. UPC-A, più codici, nessun codice
  await page.setInputFiles("#fileInput", `${fx}/upca.png`);
  await page.waitForSelector("#result.open");
  check((await page.textContent("#resCode")) === "012345678905", "UPC-A: 12 cifre con zero iniziale");
  check((await page.textContent("#resType")) === "UPC-A", "UPC-A: tipo corretto");
  await page.click("#againBtn");

  await page.setInputFiles("#fileInput", `${fx}/multi.png`);
  await page.waitForSelector("#pickDialog[open]");
  const items = await page.$$eval(".pick-value", (els) => els.map((e) => e.textContent).sort());
  check(JSON.stringify(items) === JSON.stringify(["00123457", "0012abc"]), "immagine con 2 codici: scelta tra entrambi");
  await page.click(".pick-item >> text=00123457");
  await page.waitForSelector("#result.open");
  check((await page.textContent("#resCode")) === "00123457", "EAN-8 con zeri iniziali");
  await page.click("#againBtn");

  await page.setInputFiles("#fileInput", `${fx}/none.png`);
  await page.waitForFunction(() => document.getElementById("toast").textContent.includes("Nessun codice"));
  check(true, "immagine senza codici: messaggio chiaro");

  // ---------------------------------------------------- 3b. cronologia
  await page.click("#tab-history");
  await page.waitForSelector(".hist-item");
  const count = () => page.$$eval(".hist-item", (els) => els.length);
  check((await count()) === 4, "cronologia: 4 scansioni salvate (fotocamera + immagini)");
  check((await page.textContent("#histBadge")) === "4", "badge con il numero di scansioni");
  const firstVals = await page.$$eval(".hist-value", (els) => els.map((e) => e.textContent));
  check(firstVals[0] === "00123457" && firstVals[3] === "8001234567897", "ordinata dalla più recente");
  await page.fill("#histSearch", "0042");
  await page.waitForTimeout(300);
  check((await count()) === 1, "ricerca per parte del codice");
  await page.fill("#histSearch", "");
  await page.waitForTimeout(300);

  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#exportBtn")]);
  const { readFileSync } = await import("node:fs");
  const csvPath = `${fx}/export.csv`;
  await download.saveAs(csvPath);
  const csv = readFileSync(csvPath, "utf8");
  check(/^scansioni-\d{4}-\d{2}-\d{2}\.csv$/.test(download.suggestedFilename()), "CSV: nome file con data");
  check(csv.includes('"=""012345678905"""') && csv.includes('"=""00123457"""'), "CSV: zeri iniziali protetti");
  check(csv.split("\r\n").filter(Boolean).length === 5, "CSV: intestazione + 4 righe");

  await page.click(".hist-item >> nth=0 >> .hist-del");
  await page.waitForTimeout(200);
  check((await count()) === 3, "eliminazione singola");
  await page.click("#toastAction");
  await page.waitForTimeout(300);
  check((await count()) === 4, "Annulla ripristina la scansione eliminata");

  await page.click(".hist-item >> nth=1 >> .hist-main");
  await page.waitForSelector("#result.open");
  check((await page.textContent("#resCode")) === "0012abc" || (await page.textContent("#resCode")) === "012345678905", "tocco su una voce: riapre il risultato");
  check((await page.textContent("#resWhen")).startsWith("Scansionato oggi alle"), "mostra quando è stato scansionato");
  await page.goBack();
  await page.waitForTimeout(400);
  check(!(await page.isVisible("#result.open")), "tasto Indietro chiude il foglio del risultato");
  await page.screenshot({ path: `${fx}/shot-history.png` });

  await page.reload();
  await page.click("#tab-history");
  await page.waitForSelector(".hist-item");
  check((await count()) === 4, "cronologia conservata dopo il ricaricamento");
  await page.click("#clearAllBtn");
  await page.click("#clearDialog button[value=clear]");
  await page.waitForSelector("#histEmpty:not([hidden])");
  check((await count()) === 0, "Cancella tutto svuota la cronologia");

  check(errors.length === 0, "nessun errore in console" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();

  // ---------------------------------------------------- 4. permesso negato
  // Simula il rifiuto dell'utente come fanno Safari e Chrome (NotAllowedError).
  const denied = await chromium.launch();
  const dctx = await denied.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
  await dctx.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  const dpage = await dctx.newPage();
  await dpage.goto(URL_);
  await dpage.click("#startBtn");
  await dpage.waitForSelector("#camError:not([hidden])", { timeout: 10000 });
  check((await dpage.textContent("#camErrorTitle")).includes("negato"), "permesso negato: messaggio chiaro");
  check(await dpage.isVisible("#uploadBtn"), "permesso negato: resta disponibile Carica foto");
  await dpage.screenshot({ path: `${fx}/shot-denied-dark.png` });
  await denied.close();
} finally {
  await browser.close();
  server.kill();
}

console.log(failures ? `\n${failures} controlli falliti` : "\nTutti i controlli e2e superati");
console.log("Screenshot in", fx);
process.exit(failures ? 1 : 0);
