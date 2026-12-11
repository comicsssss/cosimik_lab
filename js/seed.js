// Elenco iniziale di esercizi comuni (60).
//
// Ogni esercizio ha un id FISSO: così telefono e PC, che caricano lo stesso elenco,
// riconoscono gli stessi esercizi anche senza sincronizzarli.
// Gli id sono UUID validi (richiesto dal database Supabase) ma costruiti a mano:
// NON cambiare l'ordine e NON togliere voci. Per aggiungerne, scrivile in fondo
// alla lista e aumenta SEED_VERSION.

export const SEED_VERSION = 1;

export const MUSCLE_GROUPS = [
  'petto', 'schiena', 'spalle', 'bicipiti', 'tricipiti', 'quadricipiti',
  'femorali', 'glutei', 'polpacci', 'addome', 'avambracci',
];

// [nome, gruppo muscolare, attrezzo]
const RAW = [
  // Petto (9)
  ['Panca piana con bilanciere', 'petto', 'bilanciere'],
  ['Panca piana con manubri', 'petto', 'manubri'],
  ['Panca inclinata con bilanciere', 'petto', 'bilanciere'],
  ['Panca inclinata con manubri', 'petto', 'manubri'],
  ['Croci con manubri', 'petto', 'manubri'],
  ['Croci ai cavi', 'petto', 'cavi'],
  ['Chest press', 'petto', 'macchina'],
  ['Pectoral machine', 'petto', 'macchina'],
  ['Piegamenti sulle braccia', 'petto', 'corpo libero'],
  // Schiena (7)
  ['Trazioni alla sbarra', 'schiena', 'sbarra'],
  ['Lat machine', 'schiena', 'cavi'],
  ['Rematore con bilanciere', 'schiena', 'bilanciere'],
  ['Rematore con manubrio', 'schiena', 'manubri'],
  ['Pulley basso', 'schiena', 'cavi'],
  ['Stacco da terra', 'schiena', 'bilanciere'],
  ['Pullover ai cavi', 'schiena', 'cavi'],
  // Spalle (7)
  ['Military press', 'spalle', 'bilanciere'],
  ['Lento avanti con manubri', 'spalle', 'manubri'],
  ['Arnold press', 'spalle', 'manubri'],
  ['Alzate laterali', 'spalle', 'manubri'],
  ['Alzate frontali', 'spalle', 'manubri'],
  ['Alzate posteriori', 'spalle', 'manubri'],
  ['Face pull', 'spalle', 'cavi'],
  // Bicipiti (5)
  ['Curl con bilanciere', 'bicipiti', 'bilanciere'],
  ['Curl con manubri', 'bicipiti', 'manubri'],
  ['Curl a martello', 'bicipiti', 'manubri'],
  ['Curl su panca Scott', 'bicipiti', 'bilanciere'],
  ['Curl ai cavi', 'bicipiti', 'cavi'],
  // Tricipiti (5)
  ['French press', 'tricipiti', 'bilanciere'],
  ['Push down ai cavi', 'tricipiti', 'cavi'],
  ['Panca presa stretta', 'tricipiti', 'bilanciere'],
  ['Estensioni sopra la testa con manubrio', 'tricipiti', 'manubri'],
  ['Dip alle parallele', 'tricipiti', 'corpo libero'],
  // Quadricipiti (7)
  ['Squat con bilanciere', 'quadricipiti', 'bilanciere'],
  ['Front squat', 'quadricipiti', 'bilanciere'],
  ['Leg press', 'quadricipiti', 'macchina'],
  ['Leg extension', 'quadricipiti', 'macchina'],
  ['Hack squat', 'quadricipiti', 'macchina'],
  ['Affondi con manubri', 'quadricipiti', 'manubri'],
  ['Squat bulgaro', 'quadricipiti', 'manubri'],
  // Femorali (4)
  ['Leg curl sdraiato', 'femorali', 'macchina'],
  ['Leg curl seduto', 'femorali', 'macchina'],
  ['Stacco rumeno', 'femorali', 'bilanciere'],
  ['Good morning', 'femorali', 'bilanciere'],
  // Glutei (4)
  ['Hip thrust', 'glutei', 'bilanciere'],
  ['Glute bridge', 'glutei', 'corpo libero'],
  ['Calci ai cavi', 'glutei', 'cavi'],
  ['Abductor machine', 'glutei', 'macchina'],
  // Polpacci (3)
  ['Calf in piedi', 'polpacci', 'macchina'],
  ['Calf seduto', 'polpacci', 'macchina'],
  ['Calf alla leg press', 'polpacci', 'macchina'],
  // Addome (6)
  ['Crunch a terra', 'addome', 'corpo libero'],
  ['Crunch ai cavi', 'addome', 'cavi'],
  ['Plank', 'addome', 'corpo libero'],
  ['Sollevamento gambe alla sbarra', 'addome', 'sbarra'],
  ['Ab wheel', 'addome', 'altro'],
  ['Russian twist', 'addome', 'corpo libero'],
  // Avambracci (3)
  ['Wrist curl', 'avambracci', 'manubri'],
  ['Reverse curl', 'avambracci', 'bilanciere'],
  ['Farmer walk', 'avambracci', 'manubri'],
];

/** UUID fisso e valido per l'esercizio numero n (1, 2, 3...). */
function seedId(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/** Elenco completo, pronto per essere salvato nel database. */
export const SEED_EXERCISES = RAW.map(([name, muscleGroup, equipment], i) => ({
  id: seedId(i + 1),
  name,
  muscleGroup,
  equipment,
  notes: '',
  isCustom: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  dirty: 0, // gli esercizi di serie non vanno inviati al cloud
}));
