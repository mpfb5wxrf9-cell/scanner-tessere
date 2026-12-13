# Scanner codici a barre e QR

App web installabile (PWA) che legge codici a barre e QR con la fotocamera o da una foto/screenshot. Interfaccia in italiano, funziona offline.

- **Formati**: EAN-13, EAN-8, UPC-A, UPC-E, Code 39, Code 93, Code 128 (anche GS1-128), ITF, Codabar, GS1 DataBar (Omni, Stacked, Limited, Expanded), QR, Micro QR, Data Matrix, Aztec, PDF417.
- **Codice esatto in primo piano**: la sequenza contenuta nel codice, zeri iniziali compresi, con il pulsante *Copia codice*. Per UPC-A ci sono le 12 cifre stampate, per UPC-E le 8 cifre originali. Le forme equivalenti (EAN-13, lettura GS1 con parentesi) compaiono sotto come informazioni aggiuntive.
- **Azioni**: condividi; se il contenuto è un link, *Apri link* mostra prima dominio e indirizzo completo e chiede conferma.
- **Prodotti**: per EAN/UPC cerca nome, marca e foto su [Open Food Facts](https://world.openfoodfacts.org). Se il prodotto non c'è lo dice chiaramente e il codice resta visibile.
- **Cronologia** sul dispositivo (IndexedDB), con ricerca, eliminazione singola (con Annulla), *Cancella tutto* ed esportazione CSV per Excel. Nel CSV gli zeri iniziali restano.
- **Fotocamera**: torcia e cambio fotocamera (se il dispositivo li supporta), suono e vibrazione alla lettura, nessuna doppia lettura dello stesso codice, schermo sempre acceso durante la scansione.
- **Altro**: tema chiaro/scuro/automatico; si può anche incollare (Ctrl/Cmd+V) o trascinare un'immagine.

Tecnica: Vite + TypeScript, nessun backend. Decodifica con [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) 3.1.9 in un Web Worker: il file `.wasm` è incluso nell'app e non arriva da un CDN, quindi la lettura funziona anche offline.

## Comandi

```bash
npm install
npm run dev          # sviluppo su http://localhost:5173 (anche in rete locale)
npm run dev:https    # sviluppo in HTTPS con certificato locale (per il telefono)
npm test             # test unitari + decodifica reale di tutti i formati
npm run build        # crea la cartella dist/ da pubblicare
npm run preview      # prova la build (con service worker) su http://localhost:4173
npm run test:e2e     # test nel browser con fotocamera finta (dopo npm run build)
```

## Provarla sul telefono

La fotocamera nel browser funziona solo su **HTTPS** (o su `localhost` dello stesso dispositivo).

**A. Il telefono e il computer sono sulla stessa rete Wi-Fi** (il più rapido mentre sviluppi)
1. Sul computer: `npm run dev:https`.
2. Vite stampa un indirizzo `Network`, per esempio `https://192.168.1.20:5173/`. Aprilo sul telefono.
3. Il certificato è locale, quindi il browser mostra un avviso:
   - iPhone (Safari): *Mostra dettagli* › *visita questo sito web* › conferma;
   - Android (Chrome): *Avanzate* › *Procedi su 192.168.1.20 (non sicuro)*.
4. Tocca *Avvia fotocamera* e consenti l'accesso.

Se non si apre, controlla che il firewall del computer permetta le connessioni sulla porta 5173.

**B. Pubblicala (vedi sotto) e apri l'indirizzo https dal telefono.** È anche l'unico modo per installarla come app, con l'icona sulla schermata Home.

## Pubblicarla gratis

### GitHub Pages (già configurato)
1. Su GitHub: **Settings › Pages › Build and deployment › Source: GitHub Actions** (una volta sola).
2. Unisci il branch in `main` (o lancia a mano *Actions › Pubblica su GitHub Pages › Run workflow*).
3. Dopo un paio di minuti l'app è su `https://<utente>.github.io/<repository>/`.

Il workflow (`.github/workflows/deploy.yml`) esegue i test, crea la build e la pubblica a ogni push su `main`. L'app usa percorsi relativi, quindi funziona anche in una sottocartella.

### In alternativa
- **Netlify**: su <https://app.netlify.com/drop> trascina la cartella `dist/` (dopo `npm run build`); oppure collega il repository con comando di build `npm run build` e cartella `dist`.
- **Cloudflare Pages**: collega il repository, preset *Vite*, comando `npm run build`, cartella `dist`.

Tutti e tre danno un indirizzo HTTPS gratuito.

### Installarla sul telefono
- **iPhone**: apri l'indirizzo in Safari › *Condividi* › *Aggiungi alla schermata Home*.
- **Android**: apri l'indirizzo in Chrome › menu ⋮ › *Installa app* (o *Aggiungi a schermata Home*).

Dopo la prima apertura funziona anche senza rete. Solo la ricerca dei prodotti richiede internet.

## Note
- **Torcia e cambio fotocamera**: i pulsanti compaiono solo se il browser li supporta. La torcia funziona di sicuro con Chrome per Android e la fotocamera posteriore; su iPhone dipende dalla versione di Safari.
- **Vibrazione**: Safari su iPhone non la supporta, quindi resta solo il suono. Su iPhone il suono può essere silenziato dall'interruttore laterale.
- **UPC-A ed EAN-13 che inizia con 0** sono lo stesso codice fisico: l'app mostra le 12 cifre UPC-A e, sotto, l'equivalente EAN-13.
- **Formati senza cifra di controllo** (Code 39, ITF, Codabar): in diretta l'app accetta il codice solo dopo due letture uguali, per evitare letture sbagliate.
- **Privacy**: le scansioni restano sul dispositivo. Verso internet parte solo, per i codici EAN/UPC, la richiesta a Open Food Facts con il numero del codice.

## Struttura

```
src/
  main.ts            interfaccia e collegamenti
  camera.ts          fotocamera, torcia, cambio fotocamera, caricamento immagini
  decoder.worker.ts  zxing-wasm nel Web Worker (wasm locale)
  decode-core.ts     opzioni di lettura e post-elaborazione (testabile)
  formats.ts         elenco formati, etichette, valore esatto (UPC-A/E, GS1)
  filter.ts          anti doppia lettura e conferma per formati deboli
  history.ts         cronologia su IndexedDB e ricerca
  csv.ts             esportazione CSV
  product.ts         Open Food Facts
  settings.ts        tema, suono, vibrazione
  feedback.ts        suono e vibrazione
tests/               test unitari, di decodifica ed e2e (Playwright)
scripts/             generazione icone
```
