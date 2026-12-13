/** Restituisce l'URL se il contenuto è un link http/https apribile, altrimenti null. */
export function asLink(value: string): URL | null {
  const s = value.trim();
  if (!/^https?:\/\/\S+$/i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}
