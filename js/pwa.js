// Funzioni "da app": service worker, aggiornamenti, installazione, archiviazione protetta, stato della rete.

const emit = () => window.dispatchEvent(new Event('pwa-state'));

// ---------------------------------------------------------------------------
// Versione
// ---------------------------------------------------------------------------
export const appVersion = () => self.APP_VERSION || '?';

// ---------------------------------------------------------------------------
// Installazione ("Installa app")
// ---------------------------------------------------------------------------
let installEvent = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault(); // la proposta la facciamo noi, dal pulsante in Impostazioni
  installEvent = event;
  emit();
});
window.addEventListener('appinstalled', () => { installEvent = null; emit(); });

/** True se l'app sta girando come app installata (senza la barra del browser). */
export function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export const canInstall = () => Boolean(installEvent);

/** Apre la finestra di installazione del browser. Restituisce true se l'utente accetta. */
export async function promptInstall() {
  if (!installEvent) return false;
  const event = installEvent;
  installEvent = null;
  event.prompt();
  const { outcome } = await event.userChoice;
  emit();
  return outcome === 'accepted';
}

// ---------------------------------------------------------------------------
// Service worker e avviso di aggiornamento
// ---------------------------------------------------------------------------
let registration = null;
let updateRequested = false;
let updateBar = null;

function showUpdateBar() {
  if (updateBar) return;
  updateBar = document.createElement('div');
  updateBar.className = 'update-bar';
  updateBar.setAttribute('role', 'status');
  updateBar.innerHTML = '<span>Aggiornamento disponibile</span><button class="btn small" type="button">Aggiorna</button>';
  updateBar.querySelector('button').addEventListener('click', () => {
    updateRequested = true;
    const waiting = registration && registration.waiting;
    if (waiting) waiting.postMessage('SKIP_WAITING');
    else location.reload();
  });
  document.body.appendChild(updateBar);
}

/** Registra il service worker (solo su indirizzi sicuri: https o localhost). */
export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  } catch (err) {
    console.warn('Service worker non registrato:', err);
    return null;
  }

  // C'è già una versione nuova in attesa (es. scaricata mentre l'app era chiusa)
  if (registration.waiting && navigator.serviceWorker.controller) showUpdateBar();

  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      // "installed" con un controller già attivo = è un aggiornamento (non la prima installazione)
      if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateBar();
    });
  });

  // Dopo "Aggiorna" la nuova versione prende il controllo: ricarichiamo la pagina.
  // (Alla primissima installazione il controllo cambia senza che nessuno l'abbia chiesto: si ignora.)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updateRequested) location.reload();
  });

  // Controlla se c'è una versione nuova: ogni ora e quando torni sull'app.
  const check = () => registration.update().catch(() => { /* senza rete va bene */ });
  setInterval(check, 60 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  return registration;
}

// ---------------------------------------------------------------------------
// Archiviazione protetta
// ---------------------------------------------------------------------------

/** Chiede al browser di non cancellare i dati dell'app quando manca spazio. */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch { /* non supportato */ }
  return false;
}

/** { persisted, usageBytes, quotaBytes } oppure null se il browser non lo dice. */
export async function storageInfo() {
  try {
    if (!navigator.storage) return null;
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const estimate = navigator.storage.estimate ? await navigator.storage.estimate() : {};
    return { persisted, usageBytes: estimate.usage ?? null, quotaBytes: estimate.quota ?? null };
  } catch { return null; }
}
