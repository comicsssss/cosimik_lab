# Cosimik Lab

App personale per la palestra: allenamenti, serie e pesi, progressione, schede. Funziona offline, si installa come una vera app (Android e Windows) e sincronizza i dati con Supabase.

## 1. Come è fatta

```
Cosimik_Lab/
├─ index.html            pagina principale
├─ manifest.webmanifest  nome, colori e icone dell'app installata
├─ sw.js                 "service worker": permette l'uso senza rete
├─ version.js            numero di versione (si cambia per aggiornare l'app)
├─ css/style.css         grafica
├─ icons/                icone dell'app
└─ js/
   ├─ config.js          indirizzo e chiave di Supabase  <-- l'unico file da compilare
   ├─ app.js             avvio e navigazione
   ├─ db.js, sync.js, auth.js, backup.js, pwa.js ...
   └─ views/             una schermata per file
```

I dati stanno nel browser (IndexedDB) e vengono copiati su Supabase. Se Supabase non è raggiungibile l'app funziona lo stesso e sincronizza appena torna la rete.

## 2. Usarla sul tuo computer

1. Apri la cartella `Cosimik_Lab` in Esplora file.
2. Clicca sulla barra dell'indirizzo, scrivi `cmd` e premi Invio.
3. Scrivi `py -m http.server 8000` e premi Invio (lascia la finestra aperta).
4. Apri Chrome su `http://localhost:8000`.

Dopo una modifica ai file premi CTRL+F5.
Non aprire `index.html` con doppio clic: serve il server.

## 3. Configurare Supabase

Apri `js/config.js` e inserisci:

- `SUPABASE_URL`: l'indirizzo del progetto (Project Settings > API > Project URL)
- `SUPABASE_KEY`: la chiave **publishable** (inizia con `sb_publishable_`)

**Non usare mai la chiave `secret` / `service_role`**: darebbe accesso totale ai dati. La chiave publishable è fatta per stare nel codice: i dati sono protetti dalle regole RLS create con lo script SQL.

In Supabase, nella sezione **Authentication > URL Configuration**, aggiungi tra i *Redirect URLs*:

- `http://localhost:8000/**`
- `https://TUOUTENTE.github.io/NOMEREPO/**` (dopo la pubblicazione, vedi sotto)

Il *Site URL* può essere l'indirizzo GitHub Pages.

## 4. Pubblicare su GitHub Pages (https, gratis)

L'installazione come app e l'uso offline richiedono https: GitHub Pages lo fornisce.

1. Su github.com: **New repository**, nome per esempio `cosimik-lab`, **Public**, crea.
2. Clicca **uploading an existing file** e trascina il *contenuto* della cartella `Cosimik_Lab` (non la cartella stessa: `index.html` deve stare alla base). Conferma con **Commit changes**.
3. **Settings > Pages**: Source = *Deploy from a branch*, Branch = `main`, cartella `/ (root)`, **Save**.
4. Dopo uno o due minuti l'app è su `https://TUOUTENTE.github.io/cosimik-lab/`.
5. Aggiungi quell'indirizzo ai Redirect URLs di Supabase (punto 3).

Il repository pubblico va bene perché `config.js` contiene solo l'URL e la chiave publishable. Non caricare mai la chiave secret.

**I dati sono separati per indirizzo**: `localhost` e GitHub Pages hanno archivi diversi. Per portare i dati: su localhost attendi "Sincronizzato", poi accedi sull'indirizzo GitHub Pages con la stessa email (oppure usa Esporta/Importa in Impostazioni).

## 5. Installarla

- **Android (Galaxy)**: apri l'indirizzo in Chrome, menu ⋮ > *Installa app* (oppure Impostazioni dell'app > *Installa app*).
- **Windows**: in Chrome o Edge clicca l'icona di installazione nella barra degli indirizzi (oppure menu > *Installa Cosimik Lab*).

Dopo l'installazione si apre in una finestra propria e funziona anche senza rete.

## 6. Pubblicare un aggiornamento

1. Modifica i file.
2. In `version.js` cambia il numero (es. `1.0.0` → `1.0.1`). È indispensabile: senza, i dispositivi continuano a usare la copia salvata.
3. Se aggiungi o rimuovi file, aggiorna l'elenco `PRECACHE` in `sw.js`.
4. Ricarica i file su GitHub.
5. All'apertura successiva compare "Aggiornamento disponibile": premi **Aggiorna**. L'avviso non interrompe mai un allenamento: scegli tu quando.

`js/config.js` si aggiorna senza cambiare versione.

## 7. Backup

- Cloud: con l'accesso effettuato i dati sono su Supabase.
- File: Impostazioni > **Esporta i dati** crea un file `.json`; **Importa da file** lo ripristina. Consigliato ogni tanto.
- Impostazioni > *App e archiviazione* mostra se il browser protegge i dati dalla cancellazione automatica.

## 8. Catalogo esercizi, foto e video

Oltre ai 60 esercizi di serie, l'app può scaricare un catalogo di circa 800 esercizi con 2 foto (posizione iniziale e finale) e le istruzioni.

- **Fonte**: [free-exercise-db](https://github.com/yuhonas/free-exercise-db), pubblico dominio (licenza Unlicense).
- **Quando**: al primo avvio con internet l'app lo scarica da sola (compare un avviso). In Impostazioni > *Catalogo esercizi* puoi scaricarlo o aggiornarlo a mano.
- **Lingua**: nomi e istruzioni sono in inglese. Gruppi muscolari e attrezzi sono in italiano. La ricerca funziona anche con le parole inglesi.
- **Foto**: si caricano da internet quando premi *Info* (o ⓘ) su un esercizio. Quelle già viste restano disponibili anche offline.
- **Video**: il pulsante *Guarda i video su YouTube* apre su YouTube la ricerca dei video di quell'esercizio. Serve internet.
- **Sincronizzazione**: gli esercizi del catalogo, come quelli di serie, non vanno nel cloud: ogni dispositivo li scarica da solo. Le tue schede e gli allenamenti con questi esercizi si sincronizzano normalmente.
- Il catalogo non entra nel backup e non viene cancellato da *Cancella i dati*.

## 9. Controllo finale

- [ ] L'app si apre su `http://localhost:8000` senza errori
- [ ] Accesso via email e stato "Sincronizzato"
- [ ] Creo una scheda, avvio un allenamento, salvo serie, termino: compare nello Storico
- [ ] Il timer di recupero parte dopo ogni serie
- [ ] Grafici in Progressi
- [ ] Spengo il Wi-Fi e ricarico: l'app si apre, compare "Offline"
- [ ] Riaccendo la rete: i dati si sincronizzano
- [ ] Esporta backup funziona
- [ ] Esercizi mostra più di 60 voci; *Info* apre foto, istruzioni e il link a YouTube
- [ ] Impostazioni mostra "Installa app" (su https) e la versione
- [ ] Su un secondo dispositivo, dopo l'accesso, compaiono gli stessi dati
