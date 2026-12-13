// Impostazioni: account e sincronizzazione, backup dei dati (esporta/importa), cancellazione, stato del database.
import * as db from '../db.js';
import { getStats, DB_NAME, DB_VERSION } from '../db.js';
import { APP_NAME, SUPABASE_CONFIGURED } from '../config.js';
import { escapeHtml, formatDateTime } from '../utils.js';
import * as auth from '../auth.js';
import { getState, syncNow } from '../sync.js';
import { describeSync } from '../syncLabels.js';
import { buildBackup, parseBackup, previewImport, applyImport } from '../backup.js';
import { guard, toast, go } from '../ui.js';
import { catalogStatus, installCatalog } from '../catalog.js';
import { appVersion, isInstalled, canInstall, promptInstall, requestPersistentStorage, storageInfo } from '../pwa.js';

const NOMI = { exercises: 'esercizi personalizzati', routines: 'schede', sessions: 'allenamenti', sets: 'serie' };

export async function render(container) {
  const root = document.createElement('div');
  container.appendChild(root);

  const stats = await getStats();
  const rows = Object.entries(stats).map(([store, s]) => `
    <li>
      <span>${escapeHtml(store)}</span>
      <span class="small muted">${s.attivi} attivi · ${s.eliminati} eliminati · ${s.daInviare} da inviare</span>
    </li>`).join('');

  root.innerHTML = `
    <h1>Impostazioni</h1>
    <div class="card" id="account-card"></div>

    <div class="card" id="backup-card">
      <h2>Backup dei dati</h2>
      <p class="small muted">Salva tutti i tuoi dati in un file, oppure ripristinali da un file salvato prima.</p>
      <div class="row-actions" style="margin-top:0">
        <button class="btn" id="btn-export" type="button">Esporta i dati</button>
        <button class="btn secondary" id="btn-import" type="button">Importa da file…</button>
      </div>
      <input type="file" id="file-import" accept=".json,application/json" hidden>
      <div id="import-preview"></div>
    </div>

    <div class="card" id="catalog-card"></div>

    <div class="card" id="app-card"></div>

    <div class="card">
      <h2>Cancella i dati</h2>
      <p class="small muted">Elimina schede, allenamenti, serie ed esercizi personalizzati.
        ${auth.isLoggedIn() ? 'Essendo collegato, la cancellazione vale anche sul cloud e sugli altri dispositivi.' : 'La cancellazione riguarda solo questo dispositivo.'}</p>
      <button class="btn danger" id="btn-wipe" type="button">Cancella tutti i miei dati</button>
    </div>

    <div class="card">
      <h2>${escapeHtml(APP_NAME)}</h2>
      <p class="small muted">Database locale: ${escapeHtml(DB_NAME)} (versione ${DB_VERSION})</p>
      <ul class="list" id="db-stats">${rows}</ul>
    </div>`;

  paintAccount(root.querySelector('#account-card'));
  paintCatalog(root.querySelector('#catalog-card'));
  paintApp(root.querySelector('#app-card'));
  wireBackup(root);
  wireWipe(root);
}

// ---------------------------------------------------------------------------
// Account e sincronizzazione
// ---------------------------------------------------------------------------
function paintAccount(card) {
  function paint() {
    if (!SUPABASE_CONFIGURED) {
      card.innerHTML = `<h2>Account e cloud</h2>
        <p>Il collegamento a Supabase non è ancora configurato: compila <code>js/config.js</code>
           con l'indirizzo del progetto e la chiave.</p>`;
      return;
    }
    if (!auth.isLoggedIn()) {
      card.innerHTML = `<h2>Account e cloud</h2>
        <p>Non hai effettuato l'accesso: i dati restano solo su questo dispositivo.</p>
        <button class="btn block" id="go-login" type="button">Accedi</button>`;
      card.querySelector('#go-login').addEventListener('click', () => {
        auth.clearSkip();
        window.dispatchEvent(new Event('auth-changed'));
        go('#/login');
      });
      return;
    }
    const s = getState();
    const info = describeSync(s);
    card.innerHTML = `<h2>Account e cloud</h2>
      <p>Collegato come <strong>${escapeHtml(auth.getUser()?.email || '')}</strong></p>
      <p><span class="status-pill" data-status="${s.status}">${escapeHtml(info.text)}</span></p>
      ${s.error ? `<div class="notice error" role="alert">${escapeHtml(s.error)}</div>` : ''}
      <p class="small muted">${s.lastSyncAt ? `Ultima sincronizzazione: ${escapeHtml(formatDateTime(s.lastSyncAt))}` : 'Nessuna sincronizzazione ancora.'}</p>
      <div class="actions">
        <button class="btn" id="sync-now" type="button" ${s.status === 'syncing' ? 'disabled' : ''}>Sincronizza ora</button>
        <button class="btn secondary" id="logout" type="button">Esci</button>
      </div>`;
    card.querySelector('#sync-now').addEventListener('click', () => syncNow());
    card.querySelector('#logout').addEventListener('click', async () => {
      if (confirm('Uscire dall\'account? I dati restano su questo dispositivo.')) await auth.signOut();
    });
  }
  paint();

  // Aggiorna la scheda quando cambia lo stato; smette da sola quando lasci la schermata.
  const refresh = () => {
    if (!card.isConnected) {
      window.removeEventListener('sync-state', refresh);
      window.removeEventListener('auth-changed', refresh);
      return;
    }
    paint();
  };
  window.addEventListener('sync-state', refresh);
  window.addEventListener('auth-changed', refresh);
}

// ---------------------------------------------------------------------------
// Catalogo esercizi (foto e istruzioni)
// ---------------------------------------------------------------------------
async function paintCatalog(card) {
  async function paint(busy = false) {
    const st = await catalogStatus();
    card.innerHTML = `<h2>Catalogo esercizi</h2>
      <p>${st ? `Installato: <strong>${st.count}</strong> esercizi con foto e istruzioni.` : 'Non ancora scaricato: oltre ai tuoi 60 esercizi di serie puoi avere circa 800 esercizi con foto e istruzioni.'}</p>
      ${st ? `<p class="small muted">Ultimo aggiornamento: ${escapeHtml(formatDateTime(st.at))}</p>` : ''}
      <p class="small muted">Nomi e istruzioni sono in inglese. Le foto si caricano da internet quando apri un esercizio, poi restano disponibili anche offline. Fonte: free-exercise-db (pubblico dominio).</p>
      <button class="btn ${st ? 'secondary' : ''}" id="btn-catalog" type="button" ${busy ? 'disabled' : ''}>${busy ? 'Scarico…' : st ? 'Aggiorna catalogo' : 'Scarica catalogo'}</button>`;
    card.querySelector('#btn-catalog').addEventListener('click', guard(async () => {
      await paint(true);
      try {
        const n = await installCatalog({ force: true });
        toast(`Catalogo pronto: ${n} esercizi.`, 'ok');
      } catch (err) {
        toast(err.message, 'error', 6000);
      }
      await paint();
    }));
  }
  await paint();
}

// ---------------------------------------------------------------------------
// App: installazione, archiviazione protetta, versione
// ---------------------------------------------------------------------------
const fmtMB = (b) => (b == null ? '?' : `${(b / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB`);

async function paintApp(card) {
  async function paint() {
    const info = await storageInfo();
    let install;
    if (isInstalled()) install = '<p>✅ L\'app è installata su questo dispositivo.</p>';
    else if (canInstall()) install = '<button class="btn block" id="btn-install" type="button">Installa app</button>';
    else install = `<p class="small muted">Per installarla: su Android apri il menu ⋮ di Chrome e scegli <em>Installa app</em>;
      su Windows usa l'icona di installazione nella barra degli indirizzi di Chrome/Edge.
      (Serve l'indirizzo https della pubblicazione: da <code>localhost</code> il pulsante può non comparire.)</p>`;
    let storage = '<p class="small muted">Il browser non indica lo stato dell\'archiviazione.</p>';
    if (info) {
      storage = `<p>${info.persisted ? '🔒 Archiviazione protetta: il browser non cancella i dati da solo.'
        : '⚠️ Archiviazione non protetta: se il telefono finisce lo spazio il browser potrebbe cancellare i dati. Accedi per tenerne una copia nel cloud, oppure esporta un backup.'}</p>
        <p class="small muted">Spazio usato: ${fmtMB(info.usageBytes)} su ${fmtMB(info.quotaBytes)}</p>
        ${info.persisted ? '' : '<button class="btn secondary" id="btn-persist" type="button">Proteggi i dati</button>'}`;
    }
    card.innerHTML = `<h2>App e archiviazione</h2>${install}${storage}
      <p class="small muted">Versione ${escapeHtml(appVersion())} · ${navigator.onLine ? 'online' : 'offline'}</p>`;
    card.querySelector('#btn-install')?.addEventListener('click', async () => { await promptInstall(); });
    card.querySelector('#btn-persist')?.addEventListener('click', async () => {
      const ok = await requestPersistentStorage();
      toast(ok ? 'Archiviazione protetta.' : 'Il browser non ha concesso la protezione (succede se l\'app non è installata o usata poco).', ok ? 'ok' : 'error');
      paint();
    });
  }
  await paint();
  const refresh = () => {
    if (!card.isConnected) {
      window.removeEventListener('pwa-state', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      return;
    }
    paint();
  };
  window.addEventListener('pwa-state', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('offline', refresh);
}

// ---------------------------------------------------------------------------
// Backup: esporta / importa
// ---------------------------------------------------------------------------
function wireBackup(root) {
  const fileInput = root.querySelector('#file-import');
  const previewEl = root.querySelector('#import-preview');

  root.querySelector('#btn-export').addEventListener('click', guard(async () => {
    const backup = await buildBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `cosimik-lab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    const n = Object.values(backup.data).reduce((t, list) => t + list.length, 0);
    toast(`Backup creato: ${n} elementi.`, 'ok');
  }));

  root.querySelector('#btn-import').addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', guard(async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    previewEl.innerHTML = '';
    if (!file) return;
    const parsed = parseBackup(await file.text());
    if (!parsed.ok) { previewEl.innerHTML = `<div class="notice error" role="alert">${escapeHtml(parsed.error)}</div>`; return; }

    const preview = await previewImport(parsed.records);
    const total = Object.values(preview).reduce((t, p) => t + p.total, 0);
    if (!total) {
      previewEl.innerHTML = '<div class="notice">Il file non contiene dati da importare.</div>';
      return;
    }
    previewEl.innerHTML = `
      <div class="notice">
        <strong>Anteprima dell'importazione</strong>
        <ul class="list">${Object.entries(preview).map(([store, p]) => `
          <li><span>${NOMI[store]}</span><span class="small">${p.added} nuovi · ${p.replaced} sostituiti</span></li>`).join('')}</ul>
        ${parsed.invalid.length ? `<p class="small" style="color:var(--warn)">${parsed.invalid.length} voci non valide verranno ignorate
          (es. ${escapeHtml(parsed.invalid[0])}).</p>` : ''}
        <p class="small muted">I dati con lo stesso identificativo vengono sostituiti con quelli del file.</p>
        <div class="row-actions">
          <button class="btn" id="confirm-import" type="button">Importa</button>
          <button class="btn secondary" id="cancel-import" type="button">Annulla</button>
        </div>
      </div>`;
    previewEl.querySelector('#cancel-import').addEventListener('click', () => { previewEl.innerHTML = ''; });
    previewEl.querySelector('#confirm-import').addEventListener('click', guard(async () => {
      const saved = await applyImport(parsed.records);
      previewEl.innerHTML = `<div class="notice">Importazione completata: ${saved} elementi.</div>`;
      toast('Importazione completata.', 'ok');
    }));
  }));
}

// ---------------------------------------------------------------------------
// Cancellazione di tutti i dati (doppia conferma)
// ---------------------------------------------------------------------------
function wireWipe(root) {
  root.querySelector('#btn-wipe').addEventListener('click', guard(async () => {
    const everywhere = auth.isLoggedIn();
    if (!confirm(`Cancellare TUTTI i tuoi dati (schede, allenamenti, serie, esercizi personalizzati)${everywhere ? ' anche dal cloud e dagli altri dispositivi' : ''}?\n\nSe vuoi tenere una copia, esporta prima un backup.`)) return;
    const typed = prompt('Per confermare scrivi ELIMINA (in maiuscolo):');
    if (typed === null) return;
    if (typed.trim() !== 'ELIMINA') { toast('Parola non corretta: non è stato cancellato nulla.', 'error'); return; }
    const n = await db.wipeUserData({ propagate: everywhere });
    toast(`Dati cancellati (${n} elementi).`, 'ok');
    go('#/settings');
  }));
}
