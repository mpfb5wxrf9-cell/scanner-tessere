import "./style.css";
import { Camera, CameraError, fileToImageData, type CameraErrorKind } from "./camera";
import { Decoder } from "./decoder";
import { ReadFilter } from "./filter";
import { normalize, visibleControlChars, type ScanResult } from "./formats";
import { asLink } from "./link";
import { copyText } from "./clipboard";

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
const toastEl = $("toast");

const camera = new Camera(video);
const decoder = new Decoder();
const filter = new ReadFilter();

let scanning = false;      // ciclo di decodifica attivo
let busy = false;          // un fotogramma è in decodifica
let current: ScanResult | null = null;
let resultOpen = false;
let wantCamera = false;    // l'utente ha avviato la fotocamera (per riprenderla dopo che la pagina torna visibile)

/* ---------------------------------------------------------------- toast */
let toastTimer = 0;
export function toast(msg: string, ms = 2200): void {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), ms);
}

/* ---------------------------------------------------------------- fotocamera */
const ERRORS: Record<CameraErrorKind, [string, string]> = {
  denied: [
    "Accesso alla fotocamera negato",
    "Per scansionare dal vivo consenti l'uso della fotocamera. iPhone: Impostazioni › Safari › Fotocamera › Consenti (oppure tocca «aA» nella barra degli indirizzi › Impostazioni sito web). Android/Chrome: tocca il lucchetto accanto all'indirizzo › Autorizzazioni › Fotocamera › Consenti. Poi tocca «Riprova». Nel frattempo puoi caricare una foto del codice.",
  ],
  notfound: ["Nessuna fotocamera trovata", "Questo dispositivo non sembra avere una fotocamera disponibile. Puoi comunque caricare una foto o uno screenshot del codice."],
  inuse: ["Fotocamera occupata", "La fotocamera è usata da un'altra app o scheda. Chiudila e tocca «Riprova»."],
  insecure: ["Serve una connessione sicura (HTTPS)", "Il browser permette la fotocamera solo su pagine HTTPS (o su localhost). Apri l'app dal suo indirizzo https://. Puoi comunque caricare una foto del codice."],
  unsupported: ["Fotocamera non supportata", "Questo browser non permette l'accesso alla fotocamera. Prova con Safari o Chrome aggiornati, oppure carica una foto del codice."],
  other: ["Impossibile avviare la fotocamera", "Si è verificato un problema imprevisto. Tocca «Riprova» o carica una foto del codice."],
};

function showCamError(kind: CameraErrorKind): void {
  const [title, text] = ERRORS[kind];
  camErrorTitle.textContent = title;
  camErrorText.textContent = text;
  camError.hidden = false;
  camIdle.hidden = true;
  camControls.hidden = true;
  viewport.classList.remove("live");
  hint.textContent = "Puoi sempre leggere un codice da una foto o da uno screenshot.";
}

async function startCamera(deviceId?: string): Promise<void> {
  wantCamera = true;
  camError.hidden = true;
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
  if (!resultOpen) startScanning();
}

function stopCamera(): void {
  stopScanning();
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

function startScanning(): void {
  if (scanning || !camera.active) return;
  scanning = true;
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
    toastEl.classList.remove("show");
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
function onScan(r: ScanResult, _source: "camera" | "image"): void {
  stopScanning();
  showResult(r);
}

function codeSizeClass(v: string): string {
  if (v.length <= 14) return "xl";
  if (v.length <= 24) return "lg";
  if (v.length <= 60) return "md";
  return "sm";
}

function showResult(r: ScanResult): void {
  current = r;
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

  resultOpen = true;
  resultEl.hidden = false;
  requestAnimationFrame(() => resultEl.classList.add("open"));
  copyBtn.focus({ preventScroll: true });
}

function closeResult(): void {
  if (!resultOpen) return;
  resultOpen = false;
  resultEl.classList.remove("open");
  setTimeout(() => { if (!resultOpen) resultEl.hidden = true; }, 220);
  if (camera.active) startScanning();
}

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

/* ---------------------------------------------------------------- avvio */
$("startBtn").addEventListener("click", () => startCamera());
$("retryBtn").addEventListener("click", () => startCamera());

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (camera.active) { stopCamera(); wantCamera = true; }
  } else if (wantCamera && !camera.active) {
    startCamera(camera.deviceId ?? undefined);
  }
});

// Se il permesso è già stato concesso, avvia subito la fotocamera.
(async () => {
  try {
    const st = await navigator.permissions?.query({ name: "camera" as PermissionName });
    if (st?.state === "granted") startCamera();
    else if (st?.state === "denied") showCamError("denied");
  } catch { /* API non disponibile (es. vecchio Safari): aspetta il tocco */ }
})();
