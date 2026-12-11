// Funzioni di utilità condivise da tutta l'app.

/** Genera un identificativo unico (UUID) valido anche per Supabase. */
export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Fallback per browser molto vecchi
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Data e ora attuali in formato ISO (es. 2026-12-11T19:30:00.000Z). */
export function nowISO() {
  return new Date().toISOString();
}

/** Protegge il testo prima di inserirlo in innerHTML (evita HTML indesiderato). */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "ven 11 dic 2026" */
export function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/** "19:30" */
export function formatTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

/** "ven 11 dic 2026, 19:30" */
export function formatDateTime(iso) {
  return iso ? `${formatDate(iso)}, ${formatTime(iso)}` : '';
}

/** Durata in secondi -> "1 h 05 min" oppure "42 min" oppure "1:30" per i timer brevi. */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m >= 10) return `${m} min`;
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** Peso con virgola italiana: 62.5 -> "62,5 kg". */
export function formatKg(kg) {
  return `${Number(kg).toLocaleString('it-IT', { maximumFractionDigits: 2 })} kg`;
}

/** Numero con virgola italiana e al massimo 2 decimali: 22.5 -> "22,5". */
export function formatNum(n) {
  return Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 });
}

/** Data breve per i grafici: "11/12". */
export function formatShortDate(iso) {
  return new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
}
