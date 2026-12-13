import type { ScanResult } from "./formats";

export interface ProductInfo {
  status: "found" | "notfound";
  name?: string;
  brand?: string;
  quantity?: string;
  image?: string;
  url?: string;
}

export interface HistoryEntry extends ScanResult {
  id: number;
  at: number;                     // timestamp (ms)
  source: "camera" | "image";
  product?: ProductInfo;
}

const DB_NAME = "scanner";
const STORE = "history";
const MAX_ENTRIES = 5000;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * Cronologia salvata sul dispositivo (IndexedDB). Se IndexedDB non è disponibile
 * (es. alcune modalità private) funziona in memoria e `persistent` è false.
 */
export class History {
  private db: IDBDatabase | null = null;
  private mem: HistoryEntry[] = [];
  private memId = 1;
  persistent = false;

  async open(): Promise<void> {
    try {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const store = r.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        store.createIndex("at", "at");
      };
      this.db = await req(r);
      this.persistent = true;
      // Chiede al browser di non cancellare i dati in caso di poco spazio (dove supportato).
      navigator.storage?.persist?.().catch(() => {});
    } catch {
      this.db = null;
      this.persistent = false;
    }
  }

  private store(mode: IDBTransactionMode): IDBObjectStore {
    return this.db!.transaction(STORE, mode).objectStore(STORE);
  }

  async add(e: Omit<HistoryEntry, "id">): Promise<HistoryEntry> {
    if (!this.db) {
      const entry = { ...e, id: this.memId++ };
      this.mem.unshift(entry);
      return entry;
    }
    const id = (await req(this.store("readwrite").add(e))) as number;
    this.prune().catch(() => {});
    return { ...e, id };
  }

  async update(entry: HistoryEntry): Promise<void> {
    if (!this.db) {
      const i = this.mem.findIndex((x) => x.id === entry.id);
      if (i >= 0) this.mem[i] = entry;
      return;
    }
    await req(this.store("readwrite").put(entry));
  }

  /** Tutte le voci, dalla più recente. */
  async all(): Promise<HistoryEntry[]> {
    if (!this.db) return [...this.mem];
    const list = (await req(this.store("readonly").getAll())) as HistoryEntry[];
    return list.sort((a, b) => b.at - a.at || b.id - a.id);
  }

  async remove(id: number): Promise<void> {
    if (!this.db) { this.mem = this.mem.filter((x) => x.id !== id); return; }
    await req(this.store("readwrite").delete(id));
  }

  async clear(): Promise<void> {
    if (!this.db) { this.mem = []; return; }
    await req(this.store("readwrite").clear());
  }

  private async prune(): Promise<void> {
    const list = await this.all();
    if (list.length <= MAX_ENTRIES) return;
    const store = this.store("readwrite");
    for (const e of list.slice(MAX_ENTRIES)) store.delete(e.id);
  }
}

/** Filtra le voci per testo (codice, tipo, nome prodotto, marca). */
export function filterEntries(list: HistoryEntry[], query: string): HistoryEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter((e) =>
    [e.value, e.typeLabel, e.product?.name, e.product?.brand, ...e.extras.map((x) => x.value)]
      .some((s) => s?.toLowerCase().includes(q)),
  );
}
