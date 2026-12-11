// Home: allenamento in corso (se c'è), scheda attiva con il giorno suggerito, ultimo allenamento svolto.
import * as db from '../db.js';
import { APP_NAME } from '../config.js';
import { escapeHtml, formatDate, formatDuration, formatNum } from '../utils.js';
import { getOpenSession, sessionSummary, ts } from '../data.js';
import { renderStartPicker } from './startPicker.js';

export async function render(container) {
  const root = document.createElement('div');
  container.appendChild(root);

  const open = await getOpenSession();
  const finished = (await db.getAll('sessions')).filter((s) => s.endedAt)
    .sort((a, b) => ts(b.startedAt) - ts(a.startedAt));
  const last = finished[0] ? await sessionSummary(finished[0].id) : null;

  root.innerHTML = `
    <h1>${escapeHtml(APP_NAME)}</h1>
    ${open ? `
      <div class="card" style="border-color:var(--accent)">
        <h2>Allenamento in corso</h2>
        <p>${escapeHtml(open.dayName)} · iniziato ${escapeHtml(formatDate(open.startedAt))}</p>
        <a class="btn block" href="#/workout">Riprendi allenamento</a>
      </div>` : '<div id="picker"></div>'}
    ${last ? `
      <div class="card">
        <h2>Ultimo allenamento</h2>
        <p><strong>${escapeHtml(last.session.dayName)}</strong> · ${escapeHtml(formatDate(last.session.startedAt))}</p>
        <p class="muted small">${formatDuration(last.durationSec)} · ${last.sets.length} serie · volume ${formatNum(Math.round(last.volume))} kg</p>
        <a class="btn small secondary" href="#/history/${escapeHtml(last.session.id)}">Vedi dettaglio</a>
      </div>` : ''}`;

  if (!open) await renderStartPicker(root.querySelector('#picker'));
}
