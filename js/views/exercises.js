// Libreria esercizi: elenco con filtro per gruppo muscolare e ricerca per nome.
// Gli esercizi personalizzati si possono aggiungere, modificare ed eliminare;
// quelli di serie si usano e basta.
import * as db from '../db.js';
import { MUSCLE_GROUPS } from '../seed.js';
import { escapeHtml } from '../utils.js';
import { guard, toast, normalize, byName } from '../ui.js';
import { openExerciseInfo } from './exerciseInfo.js';

const EQUIPMENT = ['bilanciere', 'manubri', 'cavi', 'macchina', 'corpo libero', 'sbarra', 'altro'];

// Il filtro scelto resta quando si torna sulla schermata.
const filters = { group: '', equipment: '', query: '' };
const PAGE = 60; // quanti esercizi mostrare alla volta
let shownCount = PAGE;

export async function render(container) {
  const root = document.createElement('div');
  container.appendChild(root);

  root.innerHTML = `
    <h1>Esercizi</h1>
    <div class="filters">
      <div><label for="f-group">Gruppo muscolare</label>
        <select id="f-group"><option value="">Tutti</option>
          ${MUSCLE_GROUPS.map((g) => `<option value="${g}"${g === filters.group ? ' selected' : ''}>${g}</option>`).join('')}
        </select></div>
      <div><label for="f-equip">Attrezzo</label>
        <select id="f-equip"><option value="">Tutti</option></select></div>
      <div><label for="f-query">Cerca per nome</label>
        <input id="f-query" type="search" placeholder="es. panca" value="${escapeHtml(filters.query)}" autocomplete="off"></div>
      <button class="btn" id="btn-new" type="button">+ Nuovo esercizio</button>
    </div>
    <div id="form-host"></div>
    <div class="card"><div id="count" class="small muted"></div><ul class="list" id="list"></ul></div>`;

  const listEl = root.querySelector('#list');
  const countEl = root.querySelector('#count');
  const formHost = root.querySelector('#form-host');

  async function paintList() {
    const all = (await db.getAll('exercises')).sort(byName);
    const equipSel = root.querySelector('#f-equip');
    const equips = [...new Set(all.map((e) => e.equipment).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
    if (filters.equipment && !equips.includes(filters.equipment)) filters.equipment = '';
    equipSel.innerHTML = `<option value="">Tutti</option>${equips.map((q) =>
      `<option value="${escapeHtml(q)}"${q === filters.equipment ? ' selected' : ''}>${escapeHtml(q)}</option>`).join('')}`;
    const q = normalize(filters.query);
    const matching = all.filter((e) =>
      (!filters.group || e.muscleGroup === filters.group)
      && (!filters.equipment || e.equipment === filters.equipment)
      && (!q || normalize(e.name).includes(q)));
    const shown = matching.slice(0, shownCount);
    countEl.textContent = matching.length > shown.length
      ? `${matching.length} esercizi (ne mostro ${shown.length})`
      : `${matching.length} ${matching.length === 1 ? 'esercizio' : 'esercizi'}`;
    if (!shown.length) {
      listEl.innerHTML = '<li class="empty">Nessun esercizio trovato. Cambia i filtri oppure aggiungine uno nuovo.</li>';
      return;
    }
    listEl.innerHTML = shown.map((e) => `
      <li data-id="${escapeHtml(e.id)}">
        <div>
          <div class="item-title">${escapeHtml(e.name)}</div>
          <div class="small muted">${escapeHtml(e.muscleGroup)}${e.equipment ? ` · ${escapeHtml(e.equipment)}` : ''}
            ${e.isCustom ? '<span class="badge accent">personalizzato</span>' : ''}${e.catalogId ? '<span class="badge">catalogo</span>' : ''}</div>
        </div>
        <div class="row-actions" style="margin:0">
          <a class="btn small secondary" href="#/progress/${escapeHtml(e.id)}">Progressione</a>
          <button class="btn small secondary" data-act="info" type="button">Info</button>
          ${e.isCustom ? '<button class="btn small secondary" data-act="edit" type="button">Modifica</button>' : ''}
        </div>
      </li>`).join('') + (matching.length > shown.length
      ? `<li class="more"><button class="btn secondary block" data-act="more" type="button">Mostra altri (${matching.length - shown.length} rimasti)</button></li>` : '');
  }

  function openForm(exercise) {
    const isEdit = Boolean(exercise);
    const e = exercise || { name: '', muscleGroup: filters.group || 'petto', equipment: 'manubri', notes: '' };
    formHost.innerHTML = `
      <form class="card inline-form" id="ex-form" novalidate>
        <h2>${isEdit ? 'Modifica esercizio' : 'Nuovo esercizio'}</h2>
        <div><label for="x-name">Nome</label>
          <input id="x-name" maxlength="80" value="${escapeHtml(e.name)}" autocomplete="off" required></div>
        <div><label for="x-group">Gruppo muscolare</label>
          <select id="x-group">${MUSCLE_GROUPS.map((g) =>
    `<option value="${g}"${g === e.muscleGroup ? ' selected' : ''}>${g}</option>`).join('')}</select></div>
        <div><label for="x-equip">Attrezzo</label>
          <select id="x-equip">${EQUIPMENT.map((q) =>
    `<option value="${q}"${q === e.equipment ? ' selected' : ''}>${q}</option>`).join('')}</select></div>
        <div><label for="x-notes">Note (facoltative)</label>
          <textarea id="x-notes" maxlength="500">${escapeHtml(e.notes || '')}</textarea></div>
        <div class="row-actions">
          <button class="btn" type="submit">Salva</button>
          <button class="btn secondary" type="button" data-act="cancel">Annulla</button>
          ${isEdit ? '<button class="btn danger" type="button" data-act="delete">Elimina</button>' : ''}
        </div>
      </form>`;
    formHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
    formHost.querySelector('#x-name').focus({ preventScroll: true });

    formHost.querySelector('#ex-form').addEventListener('submit', guard(async (ev) => {
      ev.preventDefault();
      const name = formHost.querySelector('#x-name').value.trim();
      if (!name) { toast('Scrivi il nome dell\'esercizio.', 'error'); return; }
      await db.save('exercises', {
        ...(isEdit ? exercise : {}),
        name,
        muscleGroup: formHost.querySelector('#x-group').value,
        equipment: formHost.querySelector('#x-equip').value,
        notes: formHost.querySelector('#x-notes').value.trim(),
        isCustom: true,
      });
      formHost.innerHTML = '';
      toast(isEdit ? 'Esercizio aggiornato.' : 'Esercizio aggiunto.', 'ok');
      await paintList();
    }));
    formHost.querySelector('[data-act=cancel]').addEventListener('click', () => { formHost.innerHTML = ''; });
    const del = formHost.querySelector('[data-act=delete]');
    if (del) {
      del.addEventListener('click', guard(async () => {
        if (!confirm(`Eliminare «${exercise.name}»?\nGli allenamenti già registrati restano nello storico.`)) return;
        await db.remove('exercises', exercise.id);
        formHost.innerHTML = '';
        toast('Esercizio eliminato.', 'ok');
        await paintList();
      }));
    }
  }

  root.querySelector('#f-group').addEventListener('change', (e) => { filters.group = e.target.value; shownCount = PAGE; paintList(); });
  root.querySelector('#f-equip').addEventListener('change', (e) => { filters.equipment = e.target.value; shownCount = PAGE; paintList(); });
  root.querySelector('#f-query').addEventListener('input', (e) => { filters.query = e.target.value; shownCount = PAGE; paintList(); });
  root.querySelector('#btn-new').addEventListener('click', () => openForm(null));
  listEl.addEventListener('click', guard(async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'more') { shownCount += PAGE; await paintList(); return; }
    const ex = await db.getById('exercises', btn.closest('li').dataset.id);
    if (!ex) return;
    if (btn.dataset.act === 'info') openExerciseInfo(ex);
    if (btn.dataset.act === 'edit') openForm(ex);
  }));
  // Quando il catalogo viene scaricato, l'elenco si aggiorna da solo
  const onCatalog = () => { if (root.isConnected) paintList(); else window.removeEventListener('catalog-changed', onCatalog); };
  window.addEventListener('catalog-changed', onCatalog);

  await paintList();
}
