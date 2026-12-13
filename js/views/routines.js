// Schede di allenamento: elenco (attiva, modifica, duplica, elimina) ed editor con giorni ed esercizi.
import * as db from '../db.js';
import { uuid, escapeHtml, nowISO } from '../utils.js';
import { DEFAULT_REST } from '../data.js';
import { guard, toast, go, exerciseOptions, parseNumber, byName, enhanceExerciseSelect } from '../ui.js';
import { openExerciseInfo } from './exerciseInfo.js';

export async function render(container) {
  const root = document.createElement('div');
  container.appendChild(root);
  const part = location.hash.replace(/^#\/?/, '').split('/')[1];
  if (part) return renderEditor(root, part);
  return renderList(root);
}

// ---------------------------------------------------------------------------
// Elenco
// ---------------------------------------------------------------------------
async function renderList(root) {
  const routines = (await db.getAll('routines'))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || Date.parse(b.createdAt) - Date.parse(a.createdAt));

  root.innerHTML = `
    <div class="row-head"><h1>Schede</h1>
      <a class="btn" href="#/routines/new">+ Nuova scheda</a></div>
    <div id="list">${routines.length ? routines.map((r) => {
    const exCount = r.days.reduce((n, d) => n + d.items.length, 0);
    return `
      <div class="card" data-id="${escapeHtml(r.id)}">
        <div class="row-head"><h2>${escapeHtml(r.name)}</h2>
          ${r.isActive ? '<span class="badge accent">Attiva</span>' : ''}</div>
        <p class="muted small">${r.days.length} ${r.days.length === 1 ? 'giorno' : 'giorni'} · ${exCount} esercizi
          ${r.days.length ? `<br>${r.days.map((d) => escapeHtml(d.name)).join(' · ')}` : ''}</p>
        <div class="row-actions">
          ${r.isActive ? '' : '<button class="btn small" data-act="activate" type="button">Rendi attiva</button>'}
          <a class="btn small secondary" href="#/routines/${escapeHtml(r.id)}">Modifica</a>
          <button class="btn small secondary" data-act="duplicate" type="button">Duplica</button>
          <button class="btn small danger" data-act="delete" type="button">Elimina</button>
        </div>
      </div>`;
  }).join('') : `
      <div class="card empty">
        <p>Non hai ancora nessuna scheda.</p>
        <a class="btn" href="#/routines/new">Crea la tua prima scheda</a>
      </div>`}</div>`;

  root.querySelector('#list').addEventListener('click', guard(async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    const routine = await db.getById('routines', id);
    if (!routine) return;

    if (btn.dataset.act === 'activate') {
      await setActive(id);
      toast(`«${routine.name}» è ora la scheda attiva.`, 'ok');
    } else if (btn.dataset.act === 'duplicate') {
      await db.save('routines', {
        name: `${routine.name} (copia)`,
        isActive: false,
        createdAt: nowISO(),
        days: routine.days.map((d) => ({ ...d, id: uuid(), items: d.items.map((i) => ({ ...i })) })),
      });
      toast('Scheda duplicata.', 'ok');
    } else if (btn.dataset.act === 'delete') {
      if (!confirm(`Eliminare la scheda «${routine.name}»?\nGli allenamenti già svolti restano nello storico.`)) return;
      await db.remove('routines', id);
      toast('Scheda eliminata.', 'ok');
    }
    root.innerHTML = '';
    await renderList(root);
  }));
}

/** Rende attiva una sola scheda (le altre vengono disattivate). */
async function setActive(id) {
  for (const r of await db.getAll('routines')) {
    const shouldBeActive = r.id === id;
    if (r.isActive !== shouldBeActive) await db.save('routines', { ...r, isActive: shouldBeActive });
  }
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------
const newDay = (name) => ({ id: uuid(), name, items: [] });

async function renderEditor(root, idOrNew) {
  const exercises = (await db.getAll('exercises')).sort(byName);
  const exMap = new Map(exercises.map((e) => [e.id, e]));

  let draft;
  if (idOrNew === 'new') {
    draft = { name: '', isActive: false, days: [newDay('Giorno 1')] };
  } else {
    const found = await db.getById('routines', idOrNew);
    if (!found) {
      root.innerHTML = '<div class="notice error">Scheda non trovata.</div><a class="btn" href="#/routines">Torna alle schede</a>';
      return;
    }
    draft = structuredClone(found);
  }
  const isNew = idOrNew === 'new';

  function paint(focusSelector) {
    root.innerHTML = `
      <h1>${isNew ? 'Nuova scheda' : 'Modifica scheda'}</h1>
      <div class="card">
        <label for="r-name">Nome della scheda</label>
        <input id="r-name" maxlength="60" value="${escapeHtml(draft.name)}" placeholder="es. Push Pull Legs" autocomplete="off">
      </div>
      ${draft.days.map((day, di) => `
        <section class="card day" data-d="${di}">
          <div class="field"><label>Nome del giorno</label>
            <input class="day-name" maxlength="40" value="${escapeHtml(day.name)}" placeholder="es. Push"></div>
          ${day.items.length ? day.items.map((item, ii) => {
    const ex = exMap.get(item.exerciseId);
    return `
            <div class="item" data-i="${ii}">
              <div class="item-head">
                <div class="grow"><span class="item-title">${escapeHtml(ex ? ex.name : 'Esercizio eliminato')}</span>
                  ${ex ? `<span class="badge">${escapeHtml(ex.muscleGroup)}</span>` : ''}</div>
                ${ex ? '<button class="btn small secondary" data-act="item-info" type="button" aria-label="Informazioni sull\'esercizio">ⓘ</button>' : ''}
                <button class="btn small secondary" data-act="item-up" type="button" aria-label="Sposta su">↑</button>
                <button class="btn small secondary" data-act="item-down" type="button" aria-label="Sposta giù">↓</button>
                <button class="btn small danger" data-act="item-del" type="button" aria-label="Rimuovi esercizio">✕</button>
              </div>
              <div class="item-fields">
                <div><label>Serie</label><input class="f-sets" inputmode="numeric" value="${item.targetSets}"></div>
                <div><label>Ripetizioni</label><input class="f-reps" inputmode="numeric" value="${item.targetReps}"></div>
                <div><label>Recupero (s)</label><input class="f-rest" inputmode="numeric" value="${item.restSec}"></div>
              </div>
            </div>`;
  }).join('') : '<p class="muted small">Nessun esercizio in questo giorno.</p>'}
          <div class="add-row">
            <select class="add-select" aria-label="Aggiungi esercizio">${exerciseOptions(exercises)}</select>
            <button class="btn secondary" data-act="item-add" type="button">Aggiungi</button>
          </div>
          <div class="row-actions">
            <button class="btn small secondary" data-act="day-up" type="button">Giorno ↑</button>
            <button class="btn small secondary" data-act="day-down" type="button">Giorno ↓</button>
            <button class="btn small danger" data-act="day-del" type="button">Elimina giorno</button>
          </div>
        </section>`).join('')}
      <p><button class="btn secondary block" data-act="day-add" type="button">+ Aggiungi un giorno</button></p>
      <div class="row-actions">
        <button class="btn" data-act="save" type="button">Salva scheda</button>
        <a class="btn secondary" href="#/routines">Annulla</a>
      </div>`;
    root.querySelectorAll('.add-select').forEach((sel) => enhanceExerciseSelect(sel, exercises));
    if (focusSelector) root.querySelector(focusSelector)?.focus({ preventScroll: true });
  }

  // Le modifiche ai campi di testo/numeri aggiornano subito la bozza (senza ridisegnare la pagina).
  root.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.id === 'r-name') draft.name = t.value;
    const dayEl = t.closest('[data-d]');
    if (!dayEl) return;
    const day = draft.days[Number(dayEl.dataset.d)];
    if (t.classList.contains('day-name')) day.name = t.value;
    const itemEl = t.closest('[data-i]');
    if (itemEl) {
      const item = day.items[Number(itemEl.dataset.i)];
      if (t.classList.contains('f-sets')) item.targetSets = t.value;
      if (t.classList.contains('f-reps')) item.targetReps = t.value;
      if (t.classList.contains('f-rest')) item.restSec = t.value;
    }
  });

  const swap = (arr, i, j) => { if (j >= 0 && j < arr.length) [arr[i], arr[j]] = [arr[j], arr[i]]; };

  root.addEventListener('click', guard(async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const dayEl = btn.closest('[data-d]');
    const di = dayEl ? Number(dayEl.dataset.d) : -1;
    const day = di >= 0 ? draft.days[di] : null;
    const ii = btn.closest('[data-i]') ? Number(btn.closest('[data-i]').dataset.i) : -1;

    if (act === 'day-add') { draft.days.push(newDay(`Giorno ${draft.days.length + 1}`)); paint(); return; }
    if (act === 'day-up') { swap(draft.days, di, di - 1); paint(); return; }
    if (act === 'day-down') { swap(draft.days, di, di + 1); paint(); return; }
    if (act === 'day-del') {
      if (draft.days.length === 1) { toast('Una scheda deve avere almeno un giorno.', 'error'); return; }
      if (day.items.length && !confirm(`Eliminare il giorno «${day.name}» e i suoi ${day.items.length} esercizi?`)) return;
      draft.days.splice(di, 1); paint(); return;
    }
    if (act === 'item-add') {
      const select = dayEl.querySelector('.add-select');
      if (!select.value) { toast('Scegli prima un esercizio dall\'elenco.', 'error'); return; }
      day.items.push({ exerciseId: select.value, targetSets: 3, targetReps: 10, restSec: DEFAULT_REST });
      paint(`[data-d="${di}"] .add-select`); return;
    }
    if (act === 'item-info') { openExerciseInfo(exMap.get(day.items[ii].exerciseId)); return; }
    if (act === 'item-up') { swap(day.items, ii, ii - 1); paint(); return; }
    if (act === 'item-down') { swap(day.items, ii, ii + 1); paint(); return; }
    if (act === 'item-del') { day.items.splice(ii, 1); paint(); return; }
    if (act === 'save') await save();
  }));

  /** Controlla i dati; restituisce un messaggio d'errore oppure la scheda pulita. */
  function validate() {
    const name = draft.name.trim();
    if (!name) return { error: 'Scrivi il nome della scheda.', focus: '#r-name' };
    const days = [];
    for (let di = 0; di < draft.days.length; di++) {
      const d = draft.days[di];
      const dayName = d.name.trim();
      if (!dayName) return { error: `Scrivi il nome del giorno ${di + 1}.`, focus: `[data-d="${di}"] .day-name` };
      if (!d.items.length) return { error: `Il giorno «${dayName}» non ha esercizi.`, focus: `[data-d="${di}"] .add-select` };
      const items = [];
      for (let ii = 0; ii < d.items.length; ii++) {
        const it = d.items[ii];
        const label = `${dayName}, esercizio ${ii + 1}`;
        const sets = parseNumber(it.targetSets);
        const reps = parseNumber(it.targetReps);
        const rest = parseNumber(it.restSec);
        const at = (cls) => `[data-d="${di}"] [data-i="${ii}"] .${cls}`;
        if (!Number.isInteger(sets) || sets < 1 || sets > 20) return { error: `${label}: le serie devono essere un numero intero da 1 a 20.`, focus: at('f-sets') };
        if (!Number.isInteger(reps) || reps < 1 || reps > 100) return { error: `${label}: le ripetizioni devono essere un numero intero da 1 a 100.`, focus: at('f-reps') };
        if (!Number.isInteger(rest) || rest < 0 || rest > 600) return { error: `${label}: il recupero va da 0 a 600 secondi.`, focus: at('f-rest') };
        items.push({ exerciseId: it.exerciseId, targetSets: sets, targetReps: reps, restSec: rest });
      }
      days.push({ id: d.id, name: dayName, items });
    }
    return { routine: { ...draft, name, days } };
  }

  async function save() {
    const { error, focus, routine } = validate();
    if (error) { toast(error, 'error', 5000); root.querySelector(focus)?.focus(); return; }
    const others = (await db.getAll('routines')).filter((r) => r.id !== routine.id);
    // La prima scheda creata diventa subito quella attiva.
    const makeActive = routine.isActive || !others.some((r) => r.isActive);
    const saved = await db.save('routines', {
      ...routine,
      createdAt: routine.createdAt || nowISO(),
      isActive: makeActive,
    });
    if (makeActive) await setActive(saved.id);
    toast('Scheda salvata.', 'ok');
    go('#/routines');
  }

  paint();
}
