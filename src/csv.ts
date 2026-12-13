import type { HistoryEntry } from "./history";

const SEP = ";"; // separatore usato da Excel in italiano

function quote(s: string): string {
  return '"' + s.replace(/"/g, '""') + '"';
}

/**
 * Cella "testo protetto": scritta come formula ="…", così Excel, Numbers, LibreOffice
 * e Google Fogli la mostrano come testo, senza togliere gli zeri iniziali, senza
 * notazione scientifica e senza interpretarla come formula.
 */
function textCell(s: string): string {
  const risky = /^\d+$/.test(s) || /^[=+\-@\t\r]/.test(s);
  if (risky && s.length <= 250 && !/[\r\n]/.test(s)) return quote('="' + s.replace(/"/g, '""') + '"');
  if (/^[=+\-@\t\r]/.test(s)) return quote("'" + s); // caso raro (molto lungo): neutralizza la formula
  return quote(s);
}

function pad(n: number): string { return String(n).padStart(2, "0"); }

export function toCsv(entries: HistoryEntry[]): string {
  const rows = [["Data", "Ora", "Tipo", "Codice", "Prodotto", "Marca", "Origine"].map(quote).join(SEP)];
  for (const e of entries) {
    const d = new Date(e.at);
    rows.push([
      quote(`${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`),
      quote(`${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`),
      quote(e.typeLabel),
      textCell(e.value),
      textCell(e.product?.status === "found" ? e.product.name ?? "" : ""),
      textCell(e.product?.status === "found" ? e.product.brand ?? "" : ""),
      quote(e.source === "camera" ? "Fotocamera" : "Immagine"),
    ].join(SEP));
  }
  // BOM: Excel riconosce l'UTF-8 (accenti corretti)
  return "﻿" + rows.join("\r\n") + "\r\n";
}

export function csvFileName(now = new Date()): string {
  return `scansioni-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}
