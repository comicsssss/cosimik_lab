// Storico: elenco degli allenamenti (dal più recente) e dettaglio di ognuno.
import * as db from '../db.js';
import { escapeHtml, formatDate, formatDuration, formatNum } from '../utils.js';
import { ts, volumeOf, sessionSummary } from '../data.js';
import { guard, toast, go } from '../ui.js';
import { sessionDetailHtml } from './sessionView.js';

export async function render(container) {
  const root = document.createElement('div');
  container.appendChild(root);
  const id = location.hash.replace(/^#\/?/, '').split('/')[1];
  if (id) return renderDetail(root, id);
  return renderList(root);
}

async function renderList(root) {
  const [sessions, allSets] = await Promise.all([db.getAll('sessions'), db.getAll('sets')]);
  sessions.sort((a, b) => ts(b.startedAt) - ts(a.startedAt));
  const setsBySession = new Map();
  for (const s of allSets) {
    if (!setsBySession.has(s.sessionId)) setsBySession.set(s.sessionId, []);
    setsBySession.get(s.sessionId).push(s);
  }

  root.innerHTML = `
    <h1>Storico</h1>
    ${sessions.length ? sessions.map((s) => {
    const sets = setsBySession.get(s.id) || [];
    const duration = s.endedAt ? formatDuration((ts(s.endedAt) - ts(s.startedAt)) / 1000) : null;
    return `
      <a class="card hist-card" href="${s.endedAt ? `#/history/${escapeHtml(s.id)}` : '#/workout'}">
        <div class="row-head"><h2>${escapeHtml(s.dayName)}</h2>
          ${s.endedAt ? '' : '<span class="badge accent">in corso</span>'}</div>
        <p class="muted small">${escapeHtml(formatDate(s.startedAt))}${duration ? ` · ${duration}` : ''}
          · ${sets.length} serie · volume ${formatNum(Math.round(volumeOf(sets)))} kg</p>
      </a>`;
  }).join('') : `
      <div class="card empty"><p>Non hai ancora registrato nessun allenamento.</p>
        <a class="btn" href="#/home">Inizia il primo</a></div>`}`;
}

async function renderDetail(root, id) {
  const summary = await sessionSummary(id);
  if (!summary) {
    root.innerHTML = '<div class="notice error">Allenamento non trovato.</div><a class="btn" href="#/history">Torna allo storico</a>';
    return;
  }
  root.innerHTML = `
    <p><a class="link" href="#/history">← Storico</a></p>
    <h1>${escapeHtml(summary.session.dayName)}</h1>
    <p class="muted">${escapeHtml(formatDate(summary.session.startedAt))}</p>
    ${sessionDetailHtml(summary)}
    <p><button class="btn danger" id="del" type="button">Elimina allenamento</button></p>`;

  root.querySelector('#del').addEventListener('click', guard(async () => {
    if (!confirm('Eliminare questo allenamento e tutte le sue serie? L\'operazione non si può annullare.')) return;
    for (const set of summary.sets) await db.remove('sets', set.id);
    await db.remove('sessions', summary.session.id);
    toast('Allenamento eliminato.', 'ok');
    go('#/history');
  }));
}
