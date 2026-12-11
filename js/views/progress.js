// Progressione di un esercizio: carico massimo e volume allenamento dopo allenamento,
// record personale e ultime sessioni. I grafici sono disegnati a mano in SVG (nessuna libreria).
import * as db from '../db.js';
import { escapeHtml, formatDate, formatNum, formatShortDate } from '../utils.js';
import { exerciseHistory } from '../data.js';
import { exerciseOptions, byName } from '../ui.js';

export async function render(container) {
  const root = document.createElement('div');
  container.appendChild(root);
  const exerciseId = location.hash.replace(/^#\/?/, '').split('/')[1] || '';

  const exercises = (await db.getAll('exercises')).sort(byName);
  const allSets = await db.getAll('sets');
  const withData = new Set(allSets.map((s) => s.exerciseId));
  // Nel menu: gli esercizi con dati, più quello richiesto anche se non ne ha.
  const choices = exercises.filter((e) => withData.has(e.id) || e.id === exerciseId);

  root.innerHTML = `
    <h1>Progressione</h1>
    <div class="card"><label for="pick">Esercizio</label>
      <select id="pick">${exerciseOptions(choices, exerciseId, choices.length ? 'Scegli un esercizio…' : 'Nessun esercizio con dati')}</select></div>
    <div id="body"></div>`;
  root.querySelector('#pick').addEventListener('change', (e) => {
    location.hash = e.target.value ? `#/progress/${e.target.value}` : '#/progress';
  });

  const body = root.querySelector('#body');
  const exercise = exercises.find((e) => e.id === exerciseId);
  if (!exercise) {
    body.innerHTML = `<div class="card empty"><p>${choices.length
      ? 'Scegli un esercizio per vedere come sono cambiati i tuoi carichi.'
      : 'Appena registrerai qualche allenamento qui vedrai i grafici dei tuoi progressi.'}</p></div>`;
    return;
  }

  const history = await exerciseHistory(exerciseId);
  if (!history.length) {
    body.innerHTML = `<div class="card empty"><p>Non hai ancora registrato serie per <strong>${escapeHtml(exercise.name)}</strong>.</p></div>`;
    return;
  }

  // Record personale: il carico più alto; a parità, la data più vecchia in cui è stato raggiunto.
  let record = null;
  for (const h of history) {
    for (const s of h.sets) {
      if (!record || s.weightKg > record.set.weightKg) record = { set: s, session: h.session };
    }
  }
  const recordSessionId = record.session.id;

  const maxPoints = history.map((h) => ({
    label: formatShortDate(h.session.startedAt),
    value: h.maxKg,
    title: `${formatDate(h.session.startedAt)}: ${formatNum(h.maxKg)} kg`,
    pr: h.session.id === recordSessionId,
  }));
  const volumePoints = history.map((h) => ({
    label: formatShortDate(h.session.startedAt),
    value: Math.round(h.volume),
    title: `${formatDate(h.session.startedAt)}: volume ${formatNum(Math.round(h.volume))} kg`,
  }));

  const recent = [...history].reverse().slice(0, 10);
  body.innerHTML = `
    <div class="summary-grid">
      <div class="stat"><b>${formatNum(record.set.weightKg)} kg</b>record personale</div>
      <div class="stat"><b>${record.set.reps}</b>rip. con il record</div>
      <div class="stat"><b>${history.length}</b>${history.length === 1 ? 'allenamento' : 'allenamenti'}</div>
      <div class="stat"><b>${escapeHtml(formatShortDate(record.session.startedAt))}</b>data del record</div>
    </div>
    <div class="card"><h2>Carico massimo (kg)</h2>${lineChart(maxPoints, 'Carico massimo per allenamento')}</div>
    <div class="card"><h2>Volume (serie × ripetizioni × kg)</h2>${lineChart(volumePoints, 'Volume per allenamento')}</div>
    <div class="card"><h2>Ultimi allenamenti</h2>
      ${recent.map((h) => `
        <div style="padding:8px 0;border-top:1px solid var(--border)">
          <div class="row-head"><strong>${escapeHtml(formatDate(h.session.startedAt))}</strong>
            <a class="link small" href="#/history/${escapeHtml(h.session.id)}">dettaglio →</a></div>
          <div class="small muted">${h.sets.map((s) => `${s.reps}×${formatNum(s.weightKg)}`).join(' · ')}</div>
        </div>`).join('')}
    </div>`;
}

/**
 * Grafico a linee in SVG. points: [{ label, value, title, pr? }].
 * Con un solo punto disegna solo il punto.
 */
function lineChart(points, description) {
  const W = 600; const H = 250;
  const pad = { left: 58, right: 30, top: 18, bottom: 36 };
  const values = points.map((p) => p.value);
  const { min, max, step } = niceScale(Math.min(...values), Math.max(...values));

  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const x = (i) => pad.left + (points.length === 1 ? innerW / 2 : (innerW * i) / (points.length - 1));
  const y = (v) => pad.top + innerH - ((v - min) / (max - min)) * innerH;

  let grid = '';
  for (let t = min; t <= max + step / 1000; t += step) {
    const yy = y(t).toFixed(1);
    grid += `<line class="grid" x1="${pad.left}" x2="${W - pad.right}" y1="${yy}" y2="${yy}"></line>
      <text x="${pad.left - 8}" y="${(y(t) + 5).toFixed(1)}" text-anchor="end">${formatNum(Math.round(t * 100) / 100)}</text>`;
  }

  const line = points.length > 1
    ? `<polyline class="line" points="${points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')}"></polyline>` : '';
  const dots = points.map((p, i) => `
    <circle class="dot${p.pr ? ' pr' : ''}" cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="${p.pr ? 7 : 5.5}">
      <title>${escapeHtml(p.title)}</title></circle>`).join('');

  // Date sull'asse orizzontale: prima, ultima e qualcuna nel mezzo, senza sovrapposizioni.
  const labelEvery = Math.max(1, Math.ceil(points.length / 5));
  const labels = points.map((p, i) => (i % labelEvery === 0 || i === points.length - 1)
    ? `<text x="${x(i).toFixed(1)}" y="${H - 10}" text-anchor="middle">${escapeHtml(p.label)}</text>` : '').join('');

  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(description)}">
    ${grid}${line}${dots}${labels}</svg>`;
}

/** Estremi e passo "tondi" per l'asse verticale (es. 0, 20, 40, 60 invece di 17,3 · 34,7...). */
function niceScale(lo, hi) {
  if (lo === hi) { lo -= 1; hi += 1; } // un solo valore: asse con un po' di margine
  const raw = (hi - lo) / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((c) => c >= raw);
  return { min: Math.max(0, Math.floor(lo / step) * step), max: Math.ceil(hi / step) * step, step };
}
