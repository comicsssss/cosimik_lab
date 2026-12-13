// Scheda di un esercizio: foto della posizione iniziale e finale, istruzioni e link ai video.
// Si apre sopra la schermata corrente (anche durante un allenamento) e si chiude senza perdere nulla.
import { escapeHtml } from '../utils.js';
import { imageUrl, youtubeUrl } from '../catalog.js';

export function openExerciseInfo(exercise) {
  if (!exercise) return;
  document.getElementById('ex-info')?.remove();

  const dlg = document.createElement('dialog');
  dlg.id = 'ex-info';
  dlg.className = 'info-dialog';
  dlg.setAttribute('aria-labelledby', 'ex-info-title');

  const tags = [exercise.muscleGroup, exercise.equipment, exercise.category, exercise.level].filter(Boolean);
  const photos = (exercise.images || []).map((path, i) => `
      <figure class="info-photo">
        <img src="${escapeHtml(imageUrl(path))}" alt="${escapeHtml(exercise.name)}: ${i === 0 ? 'posizione iniziale' : 'posizione finale'}"
             loading="lazy" crossorigin="anonymous" referrerpolicy="no-referrer">
        <figcaption class="small muted">${i === 0 ? 'Inizio' : i === 1 ? 'Fine' : `Foto ${i + 1}`}</figcaption>
      </figure>`).join('');
  const steps = (exercise.instructions || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('');

  dlg.innerHTML = `
    <div class="info-head">
      <h2 id="ex-info-title">${escapeHtml(exercise.name)}</h2>
      <button class="btn small secondary" type="button" data-close aria-label="Chiudi">✕</button>
    </div>
    <div class="info-tags">${tags.map((t) => `<span class="badge">${escapeHtml(t)}</span>`).join('')}</div>
    ${photos ? `<div class="info-photos">${photos}</div>
      <p class="small muted info-offline" hidden>Le foto servono internet: non sono ancora salvate su questo dispositivo.</p>` : ''}
    ${steps ? `<h3>Come si esegue</h3><ol class="info-steps">${steps}</ol>
      <p class="small muted">Istruzioni in inglese (fonte: free-exercise-db).</p>` : ''}
    ${!photos && !steps ? '<p class="muted">Per questo esercizio non ci sono foto né istruzioni, ma puoi cercare un video qui sotto.</p>' : ''}
    ${exercise.notes ? `<h3>Note</h3><p>${escapeHtml(exercise.notes)}</p>` : ''}
    <a class="btn block" href="${escapeHtml(youtubeUrl(exercise))}" target="_blank" rel="noopener noreferrer">▶ Guarda i video su YouTube</a>`;

  // Foto non raggiungibili (offline): si nasconde l'immagine rotta e si spiega perché
  dlg.querySelectorAll('.info-photo img').forEach((img) => {
    img.addEventListener('error', () => {
      img.closest('.info-photo').hidden = true;
      dlg.querySelector('.info-offline')?.removeAttribute('hidden');
    });
  });
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); }); // clic fuori
  dlg.addEventListener('close', () => dlg.remove());

  document.body.appendChild(dlg);
  dlg.showModal();
}
