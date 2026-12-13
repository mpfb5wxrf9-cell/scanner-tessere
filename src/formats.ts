/**
 * Formati richiesti e normalizzazione dei risultati di zxing-wasm.
 * Regola d'oro: il valore principale è sempre la sequenza esatta contenuta
 * nel codice (zeri iniziali compresi). Le forme "derivate" (EAN-13 equivalente,
 * lettura GS1 con parentesi) sono mostrate solo come informazioni aggiuntive.
 */

/** Formati passati al lettore (le radici includono le varianti: es. DataBar → Omni/Stacked/Limited/Expanded). */
export const READ_FORMATS = [
  "EAN13", "EAN8", "UPCA", "UPCE",
  "Code39", "Code93", "Code128", "ITF", "Codabar",
  "DataBar",
  "QRCode", "MicroQRCode", "DataMatrix", "Aztec", "PDF417",
] as const;

const LABELS: Record<string, string> = {
  EAN13: "EAN-13", EAN8: "EAN-8", UPCA: "UPC-A", UPCE: "UPC-E", ISBN: "EAN-13 (ISBN)",
  Code39: "Code 39", Code39Std: "Code 39", Code39Ext: "Code 39 esteso", Code32: "Code 32 (farmaci)", PZN: "PZN",
  Code93: "Code 93", Code128: "Code 128",
  ITF: "ITF", ITF14: "ITF-14", Codabar: "Codabar",
  DataBar: "GS1 DataBar", DataBarOmni: "GS1 DataBar", DataBarStk: "GS1 DataBar Stacked",
  DataBarStkOmni: "GS1 DataBar Stacked Omni", DataBarLtd: "GS1 DataBar Limited",
  DataBarExp: "GS1 DataBar Expanded", DataBarExpStk: "GS1 DataBar Expanded Stacked",
  QRCode: "QR Code", QRCodeModel1: "QR Code", QRCodeModel2: "QR Code", MicroQRCode: "Micro QR", RMQRCode: "rMQR",
  DataMatrix: "Data Matrix", Aztec: "Aztec", AztecCode: "Aztec", AztecRune: "Aztec Rune",
  PDF417: "PDF417", CompactPDF417: "PDF417 compatto", MicroPDF417: "MicroPDF417",
};

/** Formati senza checksum obbligatorio: in diretta servono due letture concordi. */
const WEAK_FORMATS = new Set(["Code39", "Code39Std", "Code39Ext", "Code32", "ITF", "ITF14", "Codabar"]);

export interface RawResult {
  text: string;          // textMode "Plain": contenuto esatto
  format: string;
  symbology: string;
  contentType: string;
  extra: string;         // JSON (può essere vuoto)
  hri?: string;          // lettura "umana" (solo GS1)
}

export interface Extra { label: string; value: string }

export interface ScanResult {
  value: string;        // sequenza esatta da mostrare/copiare
  format: string;       // formato canonico (dopo la normalizzazione)
  typeLabel: string;    // etichetta leggibile
  extras: Extra[];      // informazioni secondarie
  gtin?: string;        // codice da usare per la ricerca prodotti (solo EAN/UPC)
  isGs1: boolean;
}

function parseExtra(extra: string): Record<string, unknown> {
  if (!extra) return {};
  try { return JSON.parse(extra) as Record<string, unknown>; } catch { return {}; }
}

export function formatLabel(format: string): string {
  return LABELS[format] ?? format;
}

export function isWeakFormat(format: string): boolean {
  return WEAK_FORMATS.has(format);
}

export function normalize(raw: RawResult): ScanResult {
  const isGs1 = raw.contentType === "GS1";
  const extras: Extra[] = [];
  let value = raw.text;
  let format = raw.format;
  let gtin: string | undefined;

  if (raw.symbology === "EANUPC" || ["EAN13", "EAN8", "UPCA", "UPCE", "ISBN"].includes(format)) {
    const ex = parseExtra(raw.extra);
    if (format === "UPCE") {
      // zxing espande l'UPC-E a 13 cifre; il codice stampato è quello originale a 8 cifre.
      const original = typeof ex.UPCE === "string" ? ex.UPCE : "";
      if (/^\d{8}$/.test(original)) {
        value = original;
        extras.push({ label: "Forma estesa (EAN-13)", value: raw.text });
      }
      gtin = raw.text;
    } else if ((format === "EAN13" || format === "UPCA") && /^0\d{12}$/.test(raw.text)) {
      // Un EAN-13 che inizia con 0 è fisicamente un UPC-A: le cifre stampate sono 12.
      format = "UPCA";
      value = raw.text.slice(1);
      extras.push({ label: "Equivalente EAN-13", value: raw.text });
      gtin = raw.text;
    } else {
      gtin = raw.text;
      if (format === "EAN13" && /^97[89]/.test(raw.text)) format = "ISBN";
    }
    if (typeof ex.EanAddOn === "string" && ex.EanAddOn) extras.push({ label: "Add-on", value: ex.EanAddOn });
  }

  if (isGs1 && raw.hri && raw.hri !== value) extras.push({ label: "Lettura GS1", value: raw.hri });

  let typeLabel = formatLabel(format);
  if (isGs1 && format === "Code128") typeLabel = "GS1-128";
  else if (isGs1 && format === "DataMatrix") typeLabel = "GS1 Data Matrix";
  else if (isGs1 && format.startsWith("QRCode")) typeLabel = "GS1 QR Code";

  return { value, format, typeLabel, extras, gtin, isGs1 };
}

/** Rende visibili i caratteri di controllo (es. il separatore GS dei codici GS1) senza alterare il valore copiato. */
export function visibleControlChars(s: string): string {
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, (c) => {
    const code = c.charCodeAt(0);
    return code === 0x7f ? "␡" : String.fromCharCode(0x2400 + code);
  });
}
