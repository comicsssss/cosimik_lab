// Configurazione di Cosimik Lab.
// I due valori di Supabase servono dallo STEP 2 (login e sincronizzazione).
// Per ora lasciali come sono: l'app funziona anche senza.
//
// SUPABASE_URL: l'indirizzo del progetto, tipo https://xxxx.supabase.co
// SUPABASE_KEY: la "publishable key" (inizia con sb_publishable_).
// NON inserire MAI qui la chiave "secret" / "service_role".

export const APP_NAME = 'Cosimik Lab';
export const APP_SHORT_NAME = 'Cosimik';

export const SUPABASE_URL = 'https://yhlkqjdirrazvlstcxpu.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_mtaNSh4jSk-LyGaEMUM1HQ_U2KlX9vL';

// true solo quando i due valori sopra sono stati compilati
export const SUPABASE_CONFIGURED =
  SUPABASE_URL.startsWith('https://') && SUPABASE_KEY.length > 20 && !SUPABASE_KEY.startsWith('INSERISCI');
