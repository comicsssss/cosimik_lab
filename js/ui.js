// Piccoli strumenti per l'interfaccia, condivisi dalle schermate.
import { escapeHtml } from './utils.js';
import { MUSCLE_GROUPS } from './seed.js';

let toastHost = null;

/** Messaggio breve che compare in basso e sparisce da solo. kind: 'info' | 'error' | 'ok'. */
export function toast(message, kind = 'info', ms = 3500) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.id = 'toasts';
    toastHost.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastHost);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  toastHost.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/** Avvolge un'azione: se fallisce mostra un messaggio chiaro invece di bloccarsi in silenzio. */
export function guard(fn) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      console.error(err);
      toast(`Errore: ${err.message || err}`, 'error', 6000);
    }
  };
}

/** Va a un indirizzo; se siamo già lì forza comunque il ricaricamento della schermata. */
export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

/** Legge un numero scritto anche con la virgola. Vuoto -> null, non valido -> NaN. */
export function parseNumber(text) {
  const t = String(text ?? '').trim().replace(',', '.');
  if (t === '') return null;
  return Number.isFinite(Number(t)) ? Number(t) : NaN;
}

/** Testo senza maiuscole né accenti, per le ricerche. */
export function normalize(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export const byName = (a, b) => a.name.localeCompare(b.name, 'it');

/** Opzioni <option> raggruppate per gruppo muscolare, per i menu di scelta degli esercizi. */
export function exerciseOptions(exercises, selectedId = '', placeholder = 'Scegli un esercizio…') {
  let html = `<option value="">${escapeHtml(placeholder)}</option>`;
  for (const group of MUSCLE_GROUPS) {
    const list = exercises.filter((e) => e.muscleGroup === group).sort(byName);
    if (!list.length) continue;
    html += `<optgroup label="${escapeHtml(group)}">`;
    for (const e of list) {
      html += `<option value="${escapeHtml(e.id)}"${e.id === selectedId ? ' selected' : ''}>${escapeHtml(e.name)}</option>`;
    }
    html += '</optgroup>';
  }
  return html;
}

/**
 * Rende "ricercabile" un menu di esercizi: aggiunge una casella di ricerca sopra il menu e
 * mostra solo gli esercizi che corrispondono (necessario con centinaia di esercizi).
 */
export function enhanceExerciseSelect(select, exercises, placeholder = 'Scegli un esercizio…') {
  if (!select || select.dataset.enhanced) return;
  select.dataset.enhanced = '1';
  const LIMIT = 120;
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'pick-search';
  search.placeholder = 'Cerca un esercizio…';
  search.setAttribute('aria-label', 'Cerca un esercizio');
  search.autocomplete = 'off';
  const hint = document.createElement('div');
  hint.className = 'small muted pick-hint';
  hint.hidden = true;
  const wrap = document.createElement('div');
  wrap.className = 'pick';
  select.before(wrap);
  wrap.append(search, select, hint);

  const refresh = () => {
    const q = normalize(search.value);
    const keep = select.value;
    let list = q ? exercises.filter((e) => normalize(`${e.name} ${e.muscleGroup} ${e.equipment}`).includes(q)) : exercises;
    const total = list.length;
    if (list.length > LIMIT) list = list.slice().sort(byName).slice(0, LIMIT);
    if (keep && !list.some((e) => e.id === keep)) {
      const sel = exercises.find((e) => e.id === keep);
      if (sel) list = [sel, ...list];
    }
    select.innerHTML = exerciseOptions(list, keep, placeholder);
    hint.hidden = total <= LIMIT;
    hint.textContent = `Mostro ${LIMIT} esercizi su ${total}: scrivi di più per restringere la ricerca.`;
  };
  search.addEventListener('input', refresh);
  refresh();
}
