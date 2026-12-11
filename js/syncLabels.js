// Testi mostrati nell'interfaccia per lo stato della sincronizzazione.
import { SUPABASE_CONFIGURED } from './config.js';

/** Restituisce { text, visible } per lo stato indicato. */
export function describeSync(state) {
  const n = state.pending || 0;
  const modifiche = `${n} ${n === 1 ? 'modifica' : 'modifiche'}`;
  switch (state.status) {
    case 'syncing': return { text: 'Sincronizzazione…', visible: true };
    case 'ok': return { text: 'Sincronizzato', visible: true };
    case 'pending': return { text: `In attesa di invio (${modifiche})`, visible: true };
    case 'offline': return { text: n ? `Offline (${modifiche} da inviare)` : 'Offline', visible: true };
    case 'error': return { text: 'Errore di sincronizzazione', visible: true };
    case 'disabled': return { text: 'Non connesso', visible: SUPABASE_CONFIGURED };
    default: return { text: '', visible: false };
  }
}
