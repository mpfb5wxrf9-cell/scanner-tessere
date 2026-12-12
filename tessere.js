/* =====================================================================
   ELENCO TESSERE  —  modifica solo questo file
   ---------------------------------------------------------------------
   Ogni riga è una tessera: a sinistra il testo esatto contenuto nel
   QR code, a destra cosa deve succedere quando viene letto.

     esito     : "ok"  -> schermata verde       "negato" -> schermata rossa
     titolo    : testo grande mostrato a schermo
     messaggio : testo piccolo sotto il titolo (può essere "")
     suono     : "conferma" oppure "errore"

   Per aggiungere una tessera copia una riga, cambia il codice e i testi.
   Ricorda la virgola alla fine di ogni riga.
   ===================================================================== */

const TESSERE = {
  "TESSERA-01": { esito: "ok", titolo: "Benvenuto!", messaggio: "Accesso consentito", suono: "conferma" },

  // Esempi (togli le due barre // all'inizio della riga per attivarli):
  // "TESSERA-02": { esito: "ok",     titolo: "Ciao Marco!",     messaggio: "Accesso consentito", suono: "conferma" },
  // "TESSERA-03": { esito: "negato", titolo: "Tessera scaduta", messaggio: "Rivolgiti alla reception", suono: "errore" },
};

/* Cosa succede quando il QR letto NON è nell'elenco qui sopra */
const TESSERA_SCONOSCIUTA = { esito: "negato", titolo: "Accesso negato", messaggio: "Tessera non riconosciuta", suono: "errore" };

/* Impostazioni generali */
const IMPOSTAZIONI = {
  secondiSchermata: 3,     // quanto resta visibile la schermata verde/rossa
  maxRegistro: 500,        // quante scansioni tenere nel registro
};
