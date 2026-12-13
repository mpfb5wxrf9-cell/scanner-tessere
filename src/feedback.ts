/** Suono (Web Audio, nessun file) e vibrazione alla lettura. */
let ctx: AudioContext | null = null;

/** Da chiamare dentro un tocco dell'utente: su iOS l'audio si sblocca solo così. */
export function unlockAudio(): void {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC || ctx?.state === "running") return;
  try {
    ctx ??= new AC();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
  } catch { /* audio non disponibile */ }
}

export function beep(): void {
  if (!ctx || ctx.state !== "running") return;
  const t = ctx.currentTime;
  const tone = (freq: number, start: number, dur: number) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t + start);
    g.gain.exponentialRampToValueAtTime(0.28, t + start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
    o.connect(g).connect(ctx!.destination);
    o.start(t + start);
    o.stop(t + start + dur + 0.02);
  };
  tone(1568, 0, 0.09);
  tone(2093, 0.075, 0.12);
}

export function vibrate(): void {
  try { navigator.vibrate?.(70); } catch { /* non supportata (es. iPhone) */ }
}

export const canVibrate = typeof navigator !== "undefined" && "vibrate" in navigator;
