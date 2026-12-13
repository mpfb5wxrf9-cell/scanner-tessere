import { isWeakFormat } from "./formats";

/**
 * Filtra le letture in diretta:
 *  - evita doppie letture: lo stesso codice viene ignorato finché resta
 *    inquadrato (o è stato visto da meno di `gapMs`);
 *  - per i formati senza checksum obbligatorio chiede due letture concordi.
 */
export class ReadFilter {
  private lastKey = "";
  private lastSeen = -Infinity;
  private pendingKey = "";
  private pendingAt = -Infinity;

  constructor(private gapMs = 1500, private confirmMs = 1200) {}

  /** Restituisce true se la lettura va accettata come nuova. */
  offer(format: string, value: string, now: number): boolean {
    const key = format + "\u0000" + value;
    if (key === this.lastKey && now - this.lastSeen < this.gapMs) {
      this.lastSeen = now; // ancora inquadrato: prolunga il blocco
      return false;
    }
    if (isWeakFormat(format)) {
      if (this.pendingKey !== key || now - this.pendingAt > this.confirmMs) {
        this.pendingKey = key;
        this.pendingAt = now;
        return false;
      }
    }
    this.pendingKey = "";
    this.lastKey = key;
    this.lastSeen = now;
    return true;
  }

  /** Da chiamare quando si riprende la scansione: il codice appena letto resta bloccato finché non esce dall'inquadratura. */
  resume(now: number): void {
    this.lastSeen = now;
  }

  reset(): void {
    this.lastKey = "";
    this.lastSeen = -Infinity;
    this.pendingKey = "";
  }
}
