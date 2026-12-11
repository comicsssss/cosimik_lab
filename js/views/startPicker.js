// Riquadro per iniziare un allenamento: giorno suggerito della scheda attiva, altri giorni, allenamento libero.
// Usato sia dalla Home sia dalla schermata Allenamento quando non c'è nulla in corso.
import * as db from '../db.js';
import { escapeHtml } from '../utils.js';
import { getOpenSession, suggestedDay, startWorkout } from '../data.js';
import { guard, go } from '../ui.js';

export async function renderStartPicker(host) {
  const routines = await db.getAll('routines');
  const active = routines.find((r) => r.isActive) || null;
  const usable = active && active.days.some((d) => d.items.length);
  const suggested = usable ? await suggestedDay(active) : null;

  let html = '';
  if (usable) {
    const others = active.days.filter((d) => d.id !== suggested.id);
    html += `
      <div class="card">
        <p class="muted small" style="margin-bottom:4px">Scheda attiva</p>
        <h2 style="margin-top:0">${escapeHtml(active.name)}</h2>
        <button class="btn block" data-start-day="${escapeHtml(suggested.id)}" type="button">
          Inizia: ${escapeHtml(suggested.name)}</button>
        ${others.length ? `
          <p class="muted small" style="margin:14px 0 6px">Oppure scegli un altro giorno</p>
          <div class="row-actions" style="margin-top:0">${others.map((d) => `
            <button class="btn secondary small" data-start-day="${escapeHtml(d.id)}" type="button">${escapeHtml(d.name)}</button>`).join('')}
          </div>` : ''}
      </div>`;
  } else if (routines.length) {
    html += `
      <div class="card">
        <p>${active ? 'La scheda attiva non ha ancora esercizi.' : 'Nessuna scheda è attiva.'}</p>
        <a class="btn" href="#/routines">Vai alle schede</a>
      </div>`;
  } else {
    html += `
      <div class="card empty">
        <p>Per iniziare crea la tua prima scheda: scegli i giorni e gli esercizi.</p>
        <a class="btn" href="#/routines/new">Crea la prima scheda</a>
      </div>`;
  }
  html += '<button class="btn secondary block" data-start-free type="button">Allenamento libero (senza scheda)</button>';
  host.innerHTML = html;

  host.addEventListener('click', guard(async (ev) => {
    const dayBtn = ev.target.closest('[data-start-day]');
    const freeBtn = ev.target.closest('[data-start-free]');
    if (!dayBtn && !freeBtn) return;
    if (await getOpenSession()) { go('#/workout'); return; } // ce n'è già uno in corso
    if (dayBtn) {
      await startWorkout({ routine: active, day: active.days.find((d) => d.id === dayBtn.dataset.startDay) });
    } else {
      await startWorkout();
    }
    go('#/workout');
  }));
}
