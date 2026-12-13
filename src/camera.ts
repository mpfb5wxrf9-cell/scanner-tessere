export type CameraErrorKind = "insecure" | "unsupported" | "denied" | "notfound" | "inuse" | "other";

export class CameraError extends Error {
  constructor(public kind: CameraErrorKind, message: string) { super(message); }
}

function classify(e: unknown): CameraError {
  const name = (e as { name?: string })?.name ?? "";
  const msg = String((e as { message?: string })?.message ?? e);
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return new CameraError("denied", msg);
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return new CameraError("notfound", msg);
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return new CameraError("inuse", msg);
    case "NotSupportedError":
      return new CameraError("unsupported", msg);
    default:
      return new CameraError("other", msg);
  }
}

type TorchCaps = MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };

/** Gestione fotocamera: avvio, arresto, torcia, cambio dispositivo, cattura fotogrammi. */
export class Camera {
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
  private torchOn = false;
  deviceId: string | null = null;

  constructor(public video: HTMLVideoElement) {}

  get active(): boolean { return !!this.track && this.track.readyState === "live"; }

  async start(deviceId?: string): Promise<void> {
    if (!window.isSecureContext) throw new CameraError("insecure", "Pagina non in HTTPS");
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError("unsupported", "getUserMedia non disponibile");
    this.stop();
    const video: MediaTrackConstraints = {
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
    };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (e) {
      // Alcuni dispositivi rifiutano la risoluzione richiesta: riprova con vincoli minimi.
      if ((e as { name?: string })?.name === "OverconstrainedError") {
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId } : true, audio: false });
        } catch (e2) { throw classify(e2); }
      } else throw classify(e);
    }
    this.track = this.stream.getVideoTracks()[0] ?? null;
    this.deviceId = this.track?.getSettings().deviceId ?? deviceId ?? null;
    this.torchOn = false;
    this.video.srcObject = this.stream;
    this.video.setAttribute("playsinline", "");
    this.video.muted = true;
    await this.video.play().catch(() => {});
    await this.waitForSize();
    // Messa a fuoco continua, se disponibile (aiuta molto con i codici 1D).
    const caps = this.capabilities();
    if (caps?.focusMode?.includes("continuous")) {
      await this.track?.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
    }
  }

  private waitForSize(): Promise<void> {
    if (this.video.videoWidth) return Promise.resolve();
    return new Promise((res) => {
      const done = () => { this.video.removeEventListener("loadedmetadata", done); res(); };
      this.video.addEventListener("loadedmetadata", done);
      setTimeout(done, 3000);
    });
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.track = null;
    this.video.srcObject = null;
    this.torchOn = false;
  }

  private capabilities(): TorchCaps | null {
    try { return (this.track?.getCapabilities?.() as TorchCaps) ?? null; } catch { return null; }
  }

  get torchSupported(): boolean { return !!this.capabilities()?.torch; }
  get torch(): boolean { return this.torchOn; }

  async setTorch(on: boolean): Promise<boolean> {
    if (!this.track || !this.torchSupported) return false;
    try {
      await this.track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      this.torchOn = on;
      return true;
    } catch {
      return false;
    }
  }

  async listCameras(): Promise<MediaDeviceInfo[]> {
    try {
      return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    } catch {
      return [];
    }
  }

  /** Passa alla fotocamera successiva; restituisce l'etichetta della nuova fotocamera. */
  async next(): Promise<string> {
    const cams = await this.listCameras();
    if (cams.length < 2) return "";
    const i = cams.findIndex((c) => c.deviceId === this.deviceId);
    const nextCam = cams[(i + 1) % cams.length];
    await this.start(nextCam.deviceId);
    return nextCam.label;
  }

  /** Cattura il fotogramma corrente, ridotto in modo che il lato lungo sia al massimo maxSide. */
  grab(maxSide = 1280): ImageData | null {
    const w = this.video.videoWidth, h = this.video.videoHeight;
    if (!w || !h || this.video.readyState < 2) return null;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const cw = Math.round(w * scale), ch = Math.round(h * scale);
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    this.ctx.drawImage(this.video, 0, 0, cw, ch);
    return this.ctx.getImageData(0, 0, cw, ch);
  }
}

/** Carica un file immagine (foto, screenshot) in ImageData, rispettando l'orientamento EXIF. */
export async function fileToImageData(file: Blob, maxSide = 2600): Promise<ImageData> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#fff"; // sfondo bianco per PNG trasparenti
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}
