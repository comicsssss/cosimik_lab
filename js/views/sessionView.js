// Dettaglio di un allenamento (riepilogo): usato dopo "Termina allenamento" e dallo Storico.
import { escapeHtml, formatDateTime, formatDuration, formatNum } from '../utils.js';

/** HTML del riepilogo, a partire dal risultato di sessionSummary(). */
export function sessionDetailHtml(summary) {
  const { session, groups, prs, volume, durationSec, sets } = summary;
  const prIds = new Set(prs.map((p) => p.exerciseId));
  return `
    <div class="summary-grid">
      <div class="stat"><b>${formatDuration(durationSec)}</b>durata</div>
      <div class="stat"><b>${formatNum(Math.round(volume))} kg</b>volume totale</div>
      <div class="stat"><b>${sets.length}</b>serie</div>
      <div class="stat"><b>${groups.length}</b>esercizi</div>
    </div>
    <div class="card">
      <h2>Record personali</h2>
      ${prs.length
    ? `<ul class="list">${prs.map((p) => `
          <li><span class="pr">🏆 ${escapeHtml(p.name)}</span>
              <span>${formatNum(p.kg)} kg <span class="muted small">(prima ${formatNum(p.previous)} kg)</span></span></li>`).join('')}</ul>`
    : '<p class="muted">Nessun nuovo record questa volta.</p>'}
    </div>
    ${groups.map((g) => `
      <div class="card">
        <div class="row-head">
          <h3>${escapeHtml(g.name)} ${prIds.has(g.exerciseId) ? '<span class="pr">🏆</span>' : ''}</h3>
          <a class="link small" href="#/progress/${escapeHtml(g.exerciseId)}">andamento →</a>
        </div>
        ${g.sets.map((s) => `
          <div class="set-line"><span class="muted">Serie ${s.setNumber}</span>
            <span>${s.reps} × ${formatNum(s.weightKg)} kg</span></div>`).join('')}
      </div>`).join('') || '<div class="card"><p class="muted">Nessuna serie registrata.</p></div>'}
    ${session.notes ? `<div class="card"><h2>Note</h2><p>${escapeHtml(session.notes).replace(/\n/g, '<br>')}</p></div>` : ''}
    <p class="muted small">${escapeHtml(formatDateTime(session.startedAt))}</p>`;
}
