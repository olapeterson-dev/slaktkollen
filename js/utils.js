// Små hjälpfunktioner som används i flera delar av appen.

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Gör text säker att lägga in i HTML. */
export const esc = text => String(text ?? '').replace(/[&<>"']/g, char => HTML_ESCAPES[char]);

/** Skapar ett nytt unikt id. */
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Genitiv: "Anna" blir "Annas", men "Lars" förblir "Lars". */
export const gen = word => /[sxz]$/i.test(word) ? word : word + 's';

/** Plockar ut årtalet ur ett datum, t.ex. "ca 1952" ger "1952". Tom text om det saknas. */
export const yr = date => (String(date || '').match(/\d{4}/) || [''])[0];
