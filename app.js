/* Scanner Tessere — logica dell'app. Le tessere si modificano in tessere.js */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const video = $("video"), canvas = $("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  const scanner = $("scanner"), startPanel = $("startPanel"), startBtn = $("startBtn"), startHint = $("startHint");
  const scanHint = $("scanHint"), statusDot = $("statusDot"), statusText = $("statusText");
  const result = $("result"), resultTitle = $("resultTitle"), resultMsg = $("resultMsg"), resultCode = $("resultCode"), resultBar = $("resultBar");
  const logList = $("logList"), logEmpty = $("logEmpty"), logCount = $("logCount"), clearBtn = $("clearBtn");

  const STORAGE_KEY = "scanner-tessere-registro";
  const SCAN_EVERY_MS = 110;       // ogni quanto analizzare un fotogramma
  const MAX_SIDE = 640;            // risoluzione di analisi (più bassa = più veloce)
  const DURATA_MS = Math.max(1, Number(IMPOSTAZIONI.secondiSchermata) || 3) * 1000;

  let stream = null, running = false, showing = false, lastScan = 0;
  let audio = null, wakeLock = null;
  let blockedCode = null, blockedSeen = 0;   // evita di rileggere la stessa tessera rimasta davanti

  /* ------------------------------------------------------------ stato */
  function setStatus(text, kind) {
    statusText.textContent = text;
    statusDot.className = "dot" + (kind ? " " + kind : "");
  }

  /* ------------------------------------------------------------ suoni (Web Audio, nessun file) */
  function initAudio() {
    try {
      // iOS 17+: suona anche con l'interruttore silenzioso attivo
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch (_) {}
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audio) audio = new AC();
    if (audio.state !== "running") audio.resume();
    // "sblocca" l'audio su iOS con un suono muto, dentro il tocco dell'utente
    const b = audio.createBuffer(1, 1, 22050), s = audio.createBufferSource();
    s.buffer = b; s.connect(audio.destination); s.start(0);
  }

  function tone(freq, start, dur, type, vol, slideTo) {
    const t0 = audio.currentTime + start;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audio.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  const SUONI = {
    conferma() { tone(880, 0, 0.14, "sine", 0.35); tone(1318.5, 0.11, 0.16, "sine", 0.35); tone(1760, 0.24, 0.35, "triangle", 0.3); },
    errore()   { tone(220, 0, 0.22, "square", 0.18, 180); tone(160, 0.26, 0.42, "square", 0.18, 110); },
  };

  function play(name) {
    if (!audio) return;
    if (audio.state !== "running") audio.resume();
    (SUONI[name] || SUONI.errore)();
  }

  /* ------------------------------------------------------------ schermo sempre acceso */
  async function keepAwake() {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    try {
      if (wakeLock && !wakeLock.released) return;
      wakeLock = await navigator.wakeLock.request("screen");
    } catch (e) { console.warn("Wake Lock non disponibile:", e); }
  }

  /* ------------------------------------------------------------ fotocamera */
  async function openCamera() {
    const ideal = { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } };
    try {
      return await navigator.mediaDevices.getUserMedia({ video: ideal, audio: false });
    } catch (e) {
      if (e.name === "OverconstrainedError") return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      throw e;
    }
  }

  async function start() {
    initAudio();               // deve avvenire dentro il tocco sul pulsante
    startBtn.disabled = true;
    startHint.classList.remove("err");
    startHint.textContent = "Avvio fotocamera…";

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      return fail("La fotocamera funziona solo con un indirizzo https://");
    }
    try {
      stream = await openCamera();
      video.srcObject = stream;
      await video.play();
      stream.getVideoTracks()[0].addEventListener("ended", () => { if (running) restartCamera(); });
    } catch (e) {
      const msg = e.name === "NotAllowedError"
        ? "Permesso fotocamera negato. Abilitalo nelle impostazioni del browser e riprova."
        : "Impossibile avviare la fotocamera (" + e.name + ")";
      return fail(msg);
    }

    running = true;
    scanner.classList.add("live");
    startPanel.hidden = true;
    scanHint.hidden = false;
    setStatus("Scanner attivo", "on");
    keepAwake();
    requestAnimationFrame(loop);
  }

  function fail(msg) {
    startBtn.disabled = false;
    startHint.textContent = msg;
    startHint.classList.add("err");
    setStatus("Errore", "err");
  }

  async function restartCamera() {
    try {
      stream?.getTracks().forEach((t) => t.stop());
      stream = await openCamera();
      video.srcObject = stream;
      await video.play();
    } catch (e) {
      running = false;
      scanner.classList.remove("live");
      startPanel.hidden = false; scanHint.hidden = true;
      fail("Fotocamera interrotta: tocca Avvia");
    }
  }

  /* ------------------------------------------------------------ lettura QR */
  function loop(now) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (now - lastScan < SCAN_EVERY_MS || video.readyState < 2 || !video.videoWidth) return;
    lastScan = now;

    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const qr = jsQR(img.data, w, h, { inversionAttempts: "dontInvert" });
    const t = Date.now();

    if (blockedCode !== null && t - blockedSeen > 1200) blockedCode = null;  // tessera tolta
    if (!qr || !qr.data) return;
    if (qr.data === blockedCode) { blockedSeen = t; return; }
    if (showing) return;

    blockedCode = qr.data; blockedSeen = t;
    handle(qr.data);
  }

  /* ------------------------------------------------------------ esito */
  function handle(code) {
    const azione = Object.prototype.hasOwnProperty.call(TESSERE, code) ? TESSERE[code] : TESSERA_SCONOSCIUTA;
    const ok = azione.esito === "ok";

    addLog({ t: Date.now(), code, ok, titolo: azione.titolo });
    play(azione.suono || (ok ? "conferma" : "errore"));
    if (navigator.vibrate) navigator.vibrate(ok ? [60] : [120, 80, 120]);

    showing = true;
    resultTitle.textContent = azione.titolo || "";
    resultMsg.textContent = azione.messaggio || "";
    resultCode.textContent = code.length > 60 ? code.slice(0, 60) + "…" : code;
    result.className = "result " + (ok ? "ok" : "no");
    result.style.setProperty("--dur", DURATA_MS + "ms");
    // riavvia le animazioni CSS
    result.hidden = true; void result.offsetWidth; result.hidden = false;
    const clone = resultBar.cloneNode(); resultBar.replaceWith(clone);

    setStatus(ok ? "Accesso consentito" : "Accesso negato", ok ? "on" : "err");
    clearTimeout(handle.timer);
    handle.timer = setTimeout(() => {
      result.hidden = true;
      showing = false;
      setStatus("Scanner attivo", "on");
    }, DURATA_MS);
  }

  /* ------------------------------------------------------------ registro (salvato sul telefono) */
  function loadLog() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch (_) { return []; }
  }
  function saveLog(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (e) { console.warn(e); }
  }

  const fmt = new Intl.DateTimeFormat("it-IT", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });

  function row(entry, isNew) {
    const li = document.createElement("li");
    li.className = (entry.ok ? "ok" : "no") + (isNew ? " new" : "");
    const code = document.createElement("span");
    code.className = "code";
    code.textContent = entry.code;
    const small = document.createElement("small");
    small.textContent = entry.titolo || (entry.ok ? "Consentito" : "Negato");
    code.appendChild(small);
    const time = document.createElement("time");
    time.dateTime = new Date(entry.t).toISOString();
    time.textContent = fmt.format(entry.t).replace(",", "");
    li.append(code, time);
    return li;
  }

  function renderLog() {
    const list = loadLog();
    logList.replaceChildren(...list.map((e) => row(e, false)));
    logCount.textContent = list.length;
    logEmpty.hidden = list.length > 0;
  }

  function addLog(entry) {
    const max = Math.max(1, Number(IMPOSTAZIONI.maxRegistro) || 500);
    const list = loadLog();
    list.unshift(entry);
    list.length = Math.min(list.length, max);
    saveLog(list);
    logList.prepend(row(entry, true));
    while (logList.children.length > max) logList.lastElementChild.remove();
    logCount.textContent = list.length;
    logEmpty.hidden = true;
  }

  clearBtn.addEventListener("click", () => {
    if (!loadLog().length) return;
    if (confirm("Cancellare tutto il registro delle scansioni?")) { saveLog([]); renderLog(); }
  });

  /* ------------------------------------------------------------ eventi */
  startBtn.addEventListener("click", start);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !running) return;
    keepAwake();
    if (audio && audio.state !== "running") audio.resume();
    const track = stream?.getVideoTracks()[0];
    if (!track || track.readyState === "ended") restartCamera();
    else video.play().catch(() => {});
  });
  // su iOS l'audio può sospendersi: lo riattiviamo al primo tocco
  document.addEventListener("touchend", () => { if (audio && audio.state !== "running") audio.resume(); }, { passive: true });

  renderLog();

  /* ------------------------------------------------------------ offline */
  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW:", e)));
  }

})();
