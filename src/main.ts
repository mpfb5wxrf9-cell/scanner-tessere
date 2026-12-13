import "./style.css";
import { Camera, CameraError, fileToImageData, type CameraErrorKind } from "./camera";
import { Decoder } from "./decoder";
import { ReadFilter } from "./filter";
import { normalize, visibleControlChars, type ScanResult } from "./formats";
import { asLink } from "./link";
import { copyText } from "./clipboard";
import { History, filterEntries, type HistoryEntry } from "./history";
import { toCsv, csvFileName } from "./csv";
import { lookupProduct, type LookupOutcome } from "./product";
import { applyTheme, loadSettings, saveSettings, type Theme } from "./settings";
import { beep, canVibrate, unlockAudio, vibrate } from "./feedback";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const video = $<HTMLVideoElement>("video");
const viewport = $("viewport");
const camIdle = $("camIdle"), camError = $("camError");
const camErrorTitle = $("camErrorTitle"), camErrorText = $("camErrorText");
const camControls = $("camControls"), torchBtn = $<HTMLButtonElement>("torchBtn"), switchBtn = $<HTMLButtonElement>("switchBtn");
const hint = $("hint");
const fileInput = $<HTMLInputElement>("fileInput");
const resultEl = $("result"), resType = $("resType"), resCode = $("resCode"), resExtras = $("resExtras");
const copyBtn = $<HTMLButtonElement>("copyBtn"), copyLabel = $("copyLabel");
const shareBtn = $<HTMLButtonElement>("shareBtn"), openBtn = $<HTMLButtonElement>("openBtn");
const linkDialog = $<HTMLDialogElement>("linkDialog"), pickDialog = $<HTMLDialogElement>("pickDialog");
const toastEl = $("toast"), toastText = $("toastText"), toastAction = $<HTMLButtonElement>("toastAction");
const resWhen = $("resWhen"), productEl = $("product");

const camera = new Camera(video);
const decoder = new Decoder();
const filter = new ReadFilter();
const history = new History();

let scanning = false;      // ciclo di decodifica attivo
let busy = false;          // un fotogramma è in decodifica
let current: ScanResult | null = null;
let resultOpen = false;
let wantCamera = false;    // l'utente ha avviato la fotocamera (per riprenderla dopo che la pagina torna visibile)

/* ---------------------------------------------------------------- toast */
let toastTimer = 0;
let toastHandler: (() => void) | null = null;
function toast(msg: string, ms = 2200, action?: { label: string; run: () => void }): void {
  toastText.textContent = msg;
  toastHandler = action?.run ?? null;
  toastAction.hidden = !action;
  if (action) toastAction.textContent = action.label;
  toastEl.classList.toggle("has-action", !!action);
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, ms);
}
function hideToast(): void {
  toastEl.classList.remove("show");
  toastHandler = null;
}
toastAction.addEventListener("click", () => {
  const h = toastHandler;
  hideToast();
  h?.();
});

/* ---------------------------------------------------------------- fotocamera */
type ErrorInfo = { title: string; text: string; steps?: [string, string][] };
const ERRORS: Record<CameraErrorKind, ErrorInfo> = {
  denied: {
    title: "Accesso alla fotocamera negato",
    text: "Per scansionare dal vivo serve il permesso della fotocamera:",
    steps: [
      ["iPhone/iPad", "tocca «aA» nella barra degli indirizzi › Impostazioni sito web › Fotocamera › Consenti (oppure Impostazioni › Safari › Fotocamera)."],
      ["Android", "tocca il lucchetto o l'icona accanto all'indirizzo › Autorizzazioni › Fotocamera › Consenti."],
      ["Poi", "torna qui e tocca «Riprova». Intanto puoi caricare una foto del codice."],
    ],
  },
  notfound: { title: "Nessuna fotocamera trovata", text: "Questo dispositivo non sembra avere una fotocamera disponibile. Puoi comunque caricare una foto o uno screenshot del codice." },
  inuse: { title: "Fotocamera occupata", text: "La fotocamera è usata da un'altra app o scheda. Chiudila e tocca «Riprova»." },
  insecure: { title: "Serve una connessione sicura (HTTPS)", text: "Il browser permette la fotocamera solo su pagine https:// (o su localhost). Apri l'app dal suo indirizzo https. Puoi comunque caricare una foto del codice." },
  unsupported: { title: "Fotocamera non disponibile", text: "Questo browser non permette l'accesso alla fotocamera. Prova con Safari o Chrome aggiornati, oppure carica una foto del codice." },
  other: { title: "Impossibile avviare la fotocamera", text: "Si è verificato un problema imprevisto. Tocca «Riprova» o carica una foto del codice." },
};

function showCamError(kind: CameraErrorKind): void {
  const info = ERRORS[kind];
  camErrorTitle.textContent = info.title;
  const parts: HTMLElement[] = [el("p", "", info.text)];
  if (info.steps) {
    const ul = el("ul");
    for (const [who, what] of info.steps) {
      const li = el("li");
      li.append(el("strong", "", who + ": "), document.createTextNode(what));
      ul.appendChild(li);
    }
    parts.push(ul);
  }
  camErrorText.replaceChildren(...parts);
  camError.hidden = false;
  viewport.classList.add("has-error");
  camIdle.hidden = true;
  camControls.hidden = true;
  viewport.classList.remove("live");
  hint.textContent = "Puoi sempre leggere un codice da una foto o da uno screenshot.";
}

async function startCamera(deviceId?: string): Promise<void> {
  wantCamera = true;
  camError.hidden = true;
  viewport.classList.remove("has-error");
  camIdle.hidden = true;
  viewport.classList.add("starting");
  try {
    await camera.start(deviceId);
  } catch (e) {
    viewport.classList.remove("starting");
    wantCamera = false;
    showCamError(e instanceof CameraError ? e.kind : "other");
    return;
  } finally {
    viewport.classList.remove("starting");
  }
  viewport.classList.add("live");
  hint.textContent = "Tieni il codice dentro il riquadro, ben illuminato.";
  await refreshCamControls();
  if (!resultOpen && view === "scan") startScanning();
}

function stopCamera(): void {
  stopScanning();
  keepAwake(false);
  camera.stop();
  viewport.classList.remove("live");
  camControls.hidden = true;
}

async function refreshCamControls(): Promise<void> {
  const cams = await camera.listCameras();
  switchBtn.hidden = cams.length < 2;
  torchBtn.hidden = !camera.torchSupported;
  torchBtn.setAttribute("aria-pressed", String(camera.torch));
  camControls.hidden = switchBtn.hidden && torchBtn.hidden;
}

torchBtn.addEventListener("click", async () => {
  const ok = await camera.setTorch(!camera.torch);
  if (!ok) toast("Torcia non disponibile");
  torchBtn.setAttribute("aria-pressed", String(camera.torch));
});

switchBtn.addEventListener("click", async () => {
  switchBtn.disabled = true;
  try {
    stopScanning();
    const label = await camera.next();
    if (label) toast(label);
    await refreshCamControls();
    if (!resultOpen) startScanning();
  } catch (e) {
    showCamError(e instanceof CameraError ? e.kind : "other");
  } finally {
    switchBtn.disabled = false;
  }
});

/* ---------------------------------------------------------------- ciclo di scansione */
const FRAME_INTERVAL = 90; // ms tra un fotogramma e l'altro (se il precedente è già decodificato)

let wakeLock: { release(): Promise<void> } | null = null;
async function keepAwake(on: boolean): Promise<void> {
  try {
    if (on && !wakeLock && "wakeLock" in navigator) {
      wakeLock = await (navigator as unknown as { wakeLock: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock.request("screen");
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { wakeLock = null; }
}

function startScanning(): void {
  if (scanning || !camera.active) return;
  scanning = true;
  keepAwake(true);
  filter.resume(performance.now());
  viewport.classList.add("scanning");
  loop();
}

function stopScanning(): void {
  scanning = false;
  viewport.classList.remove("scanning");
}

async function loop(): Promise<void> {
  if (!scanning) return;
  if (!busy && camera.active) {
    const frame = camera.grab(1280);
    if (frame) {
      busy = true;
      try {
        const results = await decoder.decode(frame, "live");
        if (scanning && results.length) {
          const r = normalize(results[0]);
          if (filter.offer(r.format, r.value, performance.now())) onScan(r, "camera");
        }
      } catch (e) {
        console.warn(e);
      } finally {
        busy = false;
      }
    }
  }
  if (scanning) setTimeout(loop, FRAME_INTERVAL);
}

/* ---------------------------------------------------------------- lettura da immagine */
async function scanFile(file: File | Blob): Promise<void> {
  if (!file.type.startsWith("image/") && file.type !== "") {
    toast("Il file scelto non è un'immagine");
    return;
  }
  toast("Analisi dell'immagine…", 10000);
  try {
    let raw = await decoder.decode(await fileToImageData(file, 2600), "image");
    // Secondo tentativo a risoluzione minore: a volte aiuta con foto molto grandi o sfocate.
    if (!raw.length) raw = await decoder.decode(await fileToImageData(file, 1200), "image");
    // Rimuove i duplicati (stesso codice trovato più volte)
    const seen = new Set<string>();
    const results = raw.map(normalize).filter((r) => {
      const k = r.format + "\u0000" + r.value;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!results.length) {
      toast("Nessun codice trovato nell'immagine. Prova con una foto più nitida, ravvicinata e dritta.", 4500);
      return;
    }
    hideToast();
    if (results.length === 1) onScan(results[0], "image");
    else pickResult(results);
  } catch (e) {
    console.error(e);
    toast("Impossibile leggere questa immagine (formato non supportato?)", 4000);
  }
}

function pickResult(results: ScanResult[]): void {
  const list = $("pickList");
  list.replaceChildren();
  for (const r of results) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pick-item";
    const t = document.createElement("span"); t.className = "chip"; t.textContent = r.typeLabel;
    const v = document.createElement("span"); v.className = "pick-value"; v.textContent = visibleControlChars(r.value);
    b.append(t, v);
    b.addEventListener("click", () => { pickDialog.close(); onScan(r, "image"); });
    list.appendChild(b);
  }
  pickDialog.showModal();
}

$("uploadBtn").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const f = fileInput.files?.[0];
  fileInput.value = "";
  if (f) scanFile(f);
});

// Incolla (Ctrl/Cmd+V) di uno screenshot e trascinamento di un file sulla pagina.
document.addEventListener("paste", (e) => {
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
  const f = item?.getAsFile();
  if (f) { e.preventDefault(); scanFile(f); }
});
const dropHint = $("dropHint");
document.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); dropHint.hidden = false; } });
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) dropHint.hidden = true; });
document.addEventListener("drop", (e) => {
  dropHint.hidden = true;
  const f = e.dataTransfer?.files?.[0];
  if (f) { e.preventDefault(); scanFile(f); }
});

/* ---------------------------------------------------------------- risultato */
async function onScan(r: ScanResult, source: "camera" | "image"): Promise<void> {
  stopScanning();
  if (settings.sound) beep();
  if (settings.vibration) vibrate();
  if (source === "camera") {
    viewport.classList.remove("flash");
    void viewport.offsetWidth; // riavvia l'animazione
    viewport.classList.add("flash");
  }
  const saved = history.add({ ...r, at: Date.now(), source }).catch((e) => {
    console.error("cronologia", e);
    return null;
  });
  showResult(r, null, saved);
  if (await saved) {
    historyDirty = true;
    updateBadge();
    if (view === "history") renderHistory();
  }
}

/* ---------------------------------------------------------------- prodotto (Open Food Facts) */
let lookupToken = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

type ProductView = { kind: "loading" } | LookupOutcome;

function renderProduct(state: ProductView, retry?: () => void): void {
  productEl.hidden = false;
  productEl.replaceChildren();
  productEl.className = "product " + state.kind;
  if (state.kind === "loading") {
    productEl.append(el("span", "spinner"), el("p", "", "Cerco il prodotto su Open Food Facts…"));
    return;
  }
  if (state.kind === "found") {
    const p = state.info;
    const pic = el("div", "product-pic");
    if (p.image) {
      const img = el("img");
      img.src = p.image;
      img.alt = p.name ?? "";
      img.referrerPolicy = "no-referrer";
      img.onerror = () => { pic.classList.add("noimg"); img.remove(); };
      pic.appendChild(img);
    } else pic.classList.add("noimg");
    const body = el("div", "product-body");
    body.append(el("p", "product-name", p.name));
    const meta = [p.brand, p.quantity].filter(Boolean).join(" · ");
    if (meta) body.append(el("p", "product-meta", meta));
    if (p.url) {
      const a = el("a", "product-link", "Scheda su Open Food Facts");
      a.href = p.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      body.append(a);
    }
    productEl.append(pic, body);
    return;
  }
  const box = el("div", "product-body");
  if (state.kind === "notfound") {
    box.append(
      el("p", "product-name", "Prodotto non trovato"),
      el("p", "product-meta", "Questo codice non è presente nel database di Open Food Facts. Il codice letto qui sopra è comunque corretto."),
    );
  } else {
    box.append(el("p", "product-name", state.message), el("p", "product-meta", "Il codice letto qui sopra resta valido."));
    if (retry) {
      const b = el("button", "btn btn-secondary", "Riprova la ricerca");
      b.type = "button";
      b.addEventListener("click", retry);
      box.append(b);
    }
  }
  productEl.append(box);
}

async function runLookup(r: ScanResult, entryP: Promise<HistoryEntry | null>): Promise<void> {
  if (!r.gtin) return;
  const token = ++lookupToken;
  renderProduct({ kind: "loading" });
  const out = await lookupProduct(r.gtin, r.value);
  if (token !== lookupToken || current !== r) return; // l'utente è passato ad altro
  renderProduct(out, () => runLookup(r, entryP));
  if (out.kind === "found" || out.kind === "notfound") {
    const entry = await entryP;
    if (entry) {
      entry.product = out.info;
      await history.update(entry).catch(() => {});
      historyDirty = true;
      if (view === "history") renderHistory();
    }
  }
}

function codeSizeClass(v: string): string {
  if (v.length <= 14) return "xl";
  if (v.length <= 24) return "lg";
  if (v.length <= 60) return "md";
  return "sm";
}

function showResult(r: ScanResult, entry: HistoryEntry | null, saved?: Promise<HistoryEntry | null>): void {
  current = r;
  lookupToken++;
  productEl.hidden = true;
  if (r.gtin) {
    // Già cercato in passato (dalla cronologia)? Mostra il risultato salvato, altrimenti cerca.
    if (entry?.product) renderProduct(entry.product.status === "found" ? { kind: "found", info: entry.product } : { kind: "notfound", info: entry.product });
    else runLookup(r, saved ?? Promise.resolve(entry));
  }
  resWhen.hidden = !entry;
  if (entry) resWhen.textContent = "Scansionato " + formatWhen(entry.at);
  resType.textContent = r.typeLabel;
  resCode.textContent = visibleControlChars(r.value);
  resCode.className = "code " + codeSizeClass(r.value) + (/^[\d ]+$/.test(r.value) ? " digits" : "");
  resCode.setAttribute("aria-label", "Codice: " + r.value.split("").join(" "));

  resExtras.replaceChildren();
  for (const x of r.extras) {
    const dt = document.createElement("dt"); dt.textContent = x.label;
    const dd = document.createElement("dd"); dd.textContent = visibleControlChars(x.value);
    resExtras.append(dt, dd);
  }
  resExtras.hidden = r.extras.length === 0;

  openBtn.hidden = !asLink(r.value);
  copyLabel.textContent = "Copia codice";
  copyBtn.classList.remove("done");

  if (!resultOpen && !window.history.state?.sheet) window.history.pushState({ sheet: true }, "");
  resultOpen = true;
  resultEl.hidden = false;
  requestAnimationFrame(() => resultEl.classList.add("open"));
  copyBtn.focus({ preventScroll: true });
}

/** Chiusura dall'interfaccia: passa dalla cronologia del browser, così anche il tasto Indietro chiude il foglio. */
function closeResult(): void {
  if (!resultOpen) return;
  if (window.history.state?.sheet) window.history.back();
  else hideResult();
}

function hideResult(): void {
  if (!resultOpen) return;
  resultOpen = false;
  resultEl.classList.remove("open");
  setTimeout(() => { if (!resultOpen) resultEl.hidden = true; }, 220);
  if (camera.active && view === "scan") startScanning();
}

window.addEventListener("popstate", () => {
  if (resultOpen && !window.history.state?.sheet) hideResult();
});

resultEl.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeResult));
$("againBtn").addEventListener("click", closeResult);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && resultOpen && !linkDialog.open && !pickDialog.open) closeResult();
});

copyBtn.addEventListener("click", async () => {
  if (!current) return;
  const ok = await copyText(current.value);
  if (ok) {
    copyLabel.textContent = "Copiato!";
    copyBtn.classList.add("done");
    setTimeout(() => { copyLabel.textContent = "Copia codice"; copyBtn.classList.remove("done"); }, 1800);
  } else {
    toast("Copia non riuscita: tieni premuto sul codice per selezionarlo");
  }
});

shareBtn.addEventListener("click", async () => {
  if (!current) return;
  const text = current.value;
  const link = asLink(text);
  if (navigator.share) {
    try {
      await navigator.share(link ? { url: link.href } : { text });
      return;
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") return;
    }
  }
  if (await copyText(text)) toast("Condivisione non disponibile: codice copiato negli appunti");
  else toast("Condivisione non disponibile su questo browser");
});

openBtn.addEventListener("click", () => {
  if (!current) return;
  const url = asLink(current.value);
  if (!url) return;
  $("linkHost").textContent = url.hostname;
  $("linkUrl").textContent = url.href;
  $("linkWarn").hidden = url.protocol === "https:";
  linkDialog.returnValue = "";
  linkDialog.showModal();
});
linkDialog.addEventListener("close", () => {
  if (linkDialog.returnValue !== "open" || !current) return;
  const url = asLink(current.value);
  if (url) window.open(url.href, "_blank", "noopener,noreferrer");
});

/* ---------------------------------------------------------------- viste (Scansiona / Cronologia) */
type View = "scan" | "history";
let view: View = "scan";

function setView(v: View): void {
  if (v === view) return;
  view = v;
  $("view-scan").hidden = v !== "scan";
  $("view-history").hidden = v !== "history";
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((t) => {
    if (t.dataset.view === v) t.setAttribute("aria-current", "page");
    else t.removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0 });
  if (v === "history") {
    // Spegne la fotocamera mentre si consulta la cronologia (risparmio batteria).
    const wasOn = camera.active || wantCamera;
    stopCamera();
    wantCamera = wasOn;
    renderHistory();
  } else if (wantCamera && !camera.active) {
    startCamera(camera.deviceId ?? undefined);
  }
}
document.querySelectorAll<HTMLButtonElement>(".tab").forEach((t) =>
  t.addEventListener("click", () => setView(t.dataset.view as View)),
);

/* ---------------------------------------------------------------- cronologia */
const histList = $("histList"), histSearch = $<HTMLInputElement>("histSearch");
const histEmpty = $("histEmpty"), histEmptyText = $("histEmptyText"), histSummary = $("histSummary");
const histBadge = $("histBadge"), moreBtn = $<HTMLButtonElement>("moreBtn");
const exportBtn = $<HTMLButtonElement>("exportBtn"), clearAllBtn = $<HTMLButtonElement>("clearAllBtn");
const clearDialog = $<HTMLDialogElement>("clearDialog");
const PAGE = 200;
let entries: HistoryEntry[] = [];
let historyDirty = true;
let shown = PAGE;

const dayFmt = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });

function dayLabel(ts: number): string {
  const d = new Date(ts), today = new Date();
  const diff = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  if (diff === 0) return "Oggi";
  if (diff === 1) return "Ieri";
  const s = dayFmt.format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatWhen(ts: number): string {
  const day = dayLabel(ts);
  return (day === "Oggi" || day === "Ieri" ? day.toLowerCase() : "il " + day.toLowerCase()) + " alle " + timeFmt.format(ts);
}

async function loadEntries(): Promise<void> {
  if (!historyDirty) return;
  entries = await history.all();
  historyDirty = false;
}

async function updateBadge(): Promise<void> {
  await loadEntries();
  histBadge.hidden = entries.length === 0;
  histBadge.textContent = entries.length > 999 ? "999+" : String(entries.length);
}

async function renderHistory(): Promise<void> {
  await loadEntries();
  const list = filterEntries(entries, histSearch.value);
  const q = histSearch.value.trim();
  histList.replaceChildren();
  exportBtn.disabled = entries.length === 0;
  clearAllBtn.disabled = entries.length === 0;
  histSummary.textContent = entries.length === 0 ? "" : q
    ? `${list.length} ${list.length === 1 ? "risultato" : "risultati"} su ${entries.length}`
    : `${entries.length} ${entries.length === 1 ? "scansione" : "scansioni"}`;
  histEmpty.hidden = list.length > 0;
  histEmptyText.innerHTML = entries.length === 0
    ? "Nessuna scansione per ora.<br>I codici che leggi compariranno qui."
    : "Nessun risultato per questa ricerca.";

  let lastDay = "";
  const frag = document.createDocumentFragment();
  for (const e of list.slice(0, shown)) {
    const day = dayLabel(e.at);
    if (day !== lastDay) {
      const h = document.createElement("h3");
      h.className = "hist-day";
      h.textContent = day;
      frag.appendChild(h);
      lastDay = day;
    }
    frag.appendChild(historyItem(e));
  }
  histList.appendChild(frag);
  moreBtn.hidden = list.length <= shown;
}

const ICON_1D = '<svg viewBox="0 0 24 24"><path d="M4 5v14M7 5v14M10.5 5v14M13 5v14M16.5 5v14M20 5v14"/></svg>';
const ICON_2D = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2"/></svg>';

function historyItem(e: HistoryEntry): HTMLElement {
  const row = document.createElement("div");
  row.className = "hist-item";

  const main = document.createElement("button");
  main.type = "button";
  main.className = "hist-main";
  main.setAttribute("aria-label", `${e.typeLabel} ${e.value}, apri`);

  const thumb = document.createElement("span");
  thumb.className = "hist-thumb";
  if (e.product?.status === "found" && e.product.image) {
    const img = document.createElement("img");
    img.src = e.product.image;
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.onerror = () => img.remove();
    thumb.appendChild(img);
  } else {
    thumb.innerHTML = /QR|Matrix|Aztec|PDF|rMQR/.test(e.typeLabel) ? ICON_2D : ICON_1D;
  }

  const body = document.createElement("span");
  body.className = "hist-body";
  const val = document.createElement("span");
  val.className = "hist-value";
  val.textContent = visibleControlChars(e.value);
  const meta = document.createElement("span");
  meta.className = "hist-meta";
  const name = e.product?.status === "found" ? e.product.name : "";
  meta.textContent = [e.typeLabel, timeFmt.format(e.at), name].filter(Boolean).join(" · ");
  body.append(val, meta);
  main.append(thumb, body);
  main.addEventListener("click", () => showResult(e, e));

  const del = document.createElement("button");
  del.type = "button";
  del.className = "icon-btn hist-del";
  del.setAttribute("aria-label", "Elimina " + e.value);
  del.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
  del.addEventListener("click", async () => {
    await history.remove(e.id);
    historyDirty = true;
    await renderHistory();
    updateBadge();
    toast("Scansione eliminata", 5000, {
      label: "Annulla",
      run: async () => {
        await history.update(e); // reinserisce con lo stesso id
        historyDirty = true;
        await renderHistory();
        updateBadge();
      },
    });
  });

  row.append(main, del);
  return row;
}

let searchTimer = 0;
histSearch.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => { shown = PAGE; renderHistory(); }, 120);
});
moreBtn.addEventListener("click", () => { shown += PAGE; renderHistory(); });

clearAllBtn.addEventListener("click", () => {
  $("clearText").textContent = `Verranno eliminate tutte le ${entries.length} scansioni salvate su questo dispositivo. L'operazione non si può annullare.`;
  clearDialog.returnValue = "";
  clearDialog.showModal();
});
clearDialog.addEventListener("close", async () => {
  if (clearDialog.returnValue !== "clear") return;
  await history.clear();
  historyDirty = true;
  histSearch.value = "";
  await renderHistory();
  updateBadge();
  toast("Cronologia cancellata");
});

exportBtn.addEventListener("click", async () => {
  await loadEntries();
  const list = filterEntries(entries, histSearch.value);
  if (!list.length) return;
  const name = csvFileName();
  const blob = new Blob([toCsv(list)], { type: "text/csv;charset=utf-8" });
  const file = new File([blob], name, { type: "text/csv" });
  // Sui telefoni il foglio di condivisione permette di salvare in File/Drive o inviare il CSV.
  const touch = matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") return;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`Esportate ${list.length} scansioni`);
});

/* ---------------------------------------------------------------- impostazioni */
const settings = loadSettings();
applyTheme(settings.theme);
const settingsDialog = $<HTMLDialogElement>("settingsDialog");
const optSound = $<HTMLInputElement>("optSound"), optVibration = $<HTMLInputElement>("optVibration");

$("settingsBtn").addEventListener("click", () => {
  settingsDialog.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((r) => (r.checked = r.value === settings.theme));
  optSound.checked = settings.sound;
  optVibration.checked = settings.vibration && canVibrate;
  optVibration.disabled = !canVibrate;
  $("vibrationNote").hidden = canVibrate;
  settingsDialog.showModal();
});
settingsDialog.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === "theme") { settings.theme = t.value as Theme; applyTheme(settings.theme); }
  if (t === optSound) { settings.sound = t.checked; if (t.checked) { unlockAudio(); beep(); } }
  if (t === optVibration) { settings.vibration = t.checked; if (t.checked) vibrate(); }
  saveSettings(settings);
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(settings.theme));

// L'audio va sbloccato con un tocco dell'utente (iOS): lo facciamo a ogni tocco finché non è attivo.
document.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });

/* ---------------------------------------------------------------- avvio */
$("startBtn").addEventListener("click", () => startCamera());
$("retryBtn").addEventListener("click", () => startCamera());

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (camera.active) { stopCamera(); wantCamera = true; }
  } else if (wantCamera && !camera.active && view === "scan") {
    startCamera(camera.deviceId ?? undefined);
  }
});

history.open().then(() => {
  $("histNotice").hidden = history.persistent;
  updateBadge();
});

// Se il permesso è già stato concesso, avvia subito la fotocamera.
(async () => {
  try {
    const st = await navigator.permissions?.query({ name: "camera" as PermissionName });
    if (st?.state === "granted") startCamera();
    else if (st?.state === "denied") showCamError("denied");
  } catch { /* API non disponibile (es. vecchio Safari): aspetta il tocco */ }
})();
