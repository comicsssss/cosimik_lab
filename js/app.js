// Avvio dell'app e navigazione (router a "hash": l'indirizzo finisce con #/home, #/history...).

import { openDB, seedIfNeeded } from './db.js';
import { escapeHtml } from './utils.js';
import { handleRedirect, authRequired, isLoggedIn } from './auth.js';
import { startSync, getState } from './sync.js';
import { describeSync } from './syncLabels.js';
import { registerServiceWorker, requestPersistentStorage } from './pwa.js';
import { installCatalog } from './catalog.js';
import { toast } from './ui.js';

// Ogni schermata è un file in js/views/ che esporta render(container).
// Il file viene caricato solo quando serve.
const ROUTES = {
  login: () => import('./views/login.js'),
  home: () => import('./views/home.js'),
  workout: () => import('./views/workout.js'),
  history: () => import('./views/history.js'),
  exercises: () => import('./views/exercises.js'),
  routines: () => import('./views/routines.js'),
  progress: () => import('./views/progress.js'),
  settings: () => import('./views/settings.js'),
};
const DEFAULT_ROUTE = 'home';
// Schermate senza voce di menu propria: si evidenzia quella più vicina.
const NAV_FOR = { progress: 'exercises' };

const viewEl = document.getElementById('view');
const navLinks = document.querySelectorAll('#nav a');
const pillEl = document.getElementById('sync-status');
const netEl = document.getElementById('net-status');

let navigationCounter = 0; // evita che una schermata lenta sovrascriva una più recente

/** Nome della schermata richiesta dall'indirizzo corrente. */
function currentRoute() {
  const name = location.hash.replace(/^#\/?/, '').split('/')[0] || DEFAULT_ROUTE;
  return ROUTES[name] ? name : DEFAULT_ROUTE;
}

/** Evidenzia la voce di menu attiva. */
function highlightNav(name) {
  navLinks.forEach((a) => {
    const active = a.dataset.route === name;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

/** Mostra un messaggio d'errore chiaro nell'area principale. */
export function showError(title, detail) {
  viewEl.innerHTML = `
    <div class="notice error" role="alert">
      <strong>${escapeHtml(title)}</strong>
      <p class="small">${escapeHtml(detail || '')}</p>
    </div>`;
}

/** Indicatore di stato della sincronizzazione, in alto a destra. */
function paintPill(state = getState()) {
  const { text, visible } = describeSync(state);
  pillEl.hidden = !visible;
  pillEl.textContent = text;
  pillEl.dataset.status = state.status;
  pillEl.title = state.error || '';
  paintNet();
}

/** "Offline" in alto: compare solo se la pillola di sincronizzazione non c'è già a dirlo. */
function paintNet() {
  netEl.hidden = navigator.onLine || !pillEl.hidden;
}

/** Carica la schermata corrispondente all'indirizzo. */
async function navigate() {
  const myTurn = ++navigationCounter;
  const name = currentRoute();

  // Senza accesso si vede solo il login; con l'accesso il login non serve più.
  if (authRequired() && name !== 'login') { location.replace('#/login'); return; }
  if (name === 'login' && !authRequired()) { location.replace('#/home'); return; }

  document.body.classList.toggle('no-nav', name === 'login');
  highlightNav(NAV_FOR[name] || name);
  try {
    const module = await ROUTES[name]();
    if (myTurn !== navigationCounter) return; // nel frattempo l'utente è andato altrove
    viewEl.innerHTML = '';
    await module.render(viewEl);
    viewEl.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (err) {
    console.error(err);
    if (myTurn === navigationCounter) {
      showError('Non riesco a mostrare questa schermata', err.message);
    }
  }
}

/** Quando si entra o si esce dall'account, si aggiorna la schermata mostrata. */
function onAuthChanged() {
  paintPill();
  if (authRequired()) {
    if (currentRoute() !== 'login') location.hash = '#/login';
    else navigate();
  } else if (currentRoute() === 'login') {
    location.hash = '#/home';
  }
}

/** Avvio: apre il database, carica gli esercizi iniziali, gestisce l'arrivo dal link email. */
async function start() {
  try {
    await openDB();
    await seedIfNeeded();
  } catch (err) {
    console.error(err);
    showError('Impossibile aprire il database locale', err.message);
    return;
  }

  // Se arriviamo dal link dell'email, salva l'accesso PRIMA di far partire il router.
  await handleRedirect();

  window.addEventListener('hashchange', navigate);
  window.addEventListener('auth-changed', onAuthChanged);
  window.addEventListener('sync-state', (e) => paintPill(e.detail));
  // Quando arrivano dati nuovi dal cloud, aggiorna le schermate di sola lettura
  // (mai quelle in cui si sta scrivendo).
  window.addEventListener('data-synced', () => {
    const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (['home', 'history', 'progress'].includes(currentRoute()) && !typing) navigate();
  });
  window.addEventListener('online', paintNet);
  window.addEventListener('offline', paintNet);
  paintPill();
  navigate();
  registerServiceWorker();
  requestPersistentStorage();
  // Al primo avvio con la rete scarica da solo il catalogo esteso (se manca); senza rete riprova al prossimo avvio.
  if (navigator.onLine) {
    installCatalog().then((n) => { if (n) toast(`Catalogo esercizi scaricato: ${n} esercizi.`, 'ok'); })
      .catch((err) => console.warn('Catalogo non scaricato:', err.message));
  }
  if (isLoggedIn()) startSync();
  window.addEventListener('auth-changed', () => { if (isLoggedIn()) startSync(); });
}

start();
