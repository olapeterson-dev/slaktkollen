// Användarens ändringar i resan. De sparas i trädets 'meta' som en post med id "resa":
//   { id: 'resa', root, chapters: { nyckel: { title, text, hidden } } }
// root är personen som grenarna utgår från. Kapitlen görs automatiskt av trädet, och varje kapitel
// har en nyckel som bygger på platsen och året, så att en ändring hittar rätt kapitel nästa gång.
// Bara det som har ändrats sparas: en tom titel eller text betyder "som det står automatiskt".

export const RESA_ID = 'resa';
const MAX_TITLE = 120;
const MAX_TEXT = 1200;
const MAX_CHAPTERS = 200;

/** Resans inställningar i trädet, eller tomma om det inte finns några. */
export function journeySettings(tree) {
  const record = tree.meta[RESA_ID];
  return { root: tree.person(record?.root) ? record.root : null, chapters: cleanChapters(record?.chapters) };
}

/**
 * Kapiteländringarna som de får se ut: bara text och sant eller falskt, och inte för långa.
 * Används för allt som kommer utifrån, t.ex. en säkerhetskopia eller en länk.
 */
export function cleanChapters(input) {
  const result = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return result;
  for (const [key, edit] of Object.entries(input).slice(0, MAX_CHAPTERS)) {
    if (!edit || typeof edit !== 'object' || typeof key !== 'string' || key.length > 200) continue;
    const clean = {};
    if (typeof edit.title === 'string' && edit.title.trim()) clean.title = edit.title.trim().slice(0, MAX_TITLE);
    if (typeof edit.text === 'string' && edit.text.trim()) clean.text = edit.text.trim().slice(0, MAX_TEXT);
    if (edit.hidden === true) clean.hidden = true;
    if (Object.keys(clean).length) result[key] = clean;
  }
  return result;
}

/** Posten som sparas, med en ändring för ett kapitel. En tom ändring tar bort kapitlet ur posten. */
export function withEdit(tree, key, edit) {
  const { root, chapters } = journeySettings(tree);
  const next = { ...chapters, [key]: edit };
  return { id: RESA_ID, root: root || '', chapters: cleanChapters(next) };
}

/** Posten som sparas, med en ny person som grenarna utgår från och kapitel som döljs eller visas. */
export function withSettings(tree, { root, hidden = null }) {
  const current = journeySettings(tree), chapters = { ...current.chapters };
  if (hidden) {
    for (const [key, isHidden] of Object.entries(hidden)) chapters[key] = { ...chapters[key], hidden: isHidden };
  }
  return { id: RESA_ID, root: root ?? current.root ?? '', chapters: cleanChapters(chapters) };
}

/**
 * Berättelsen med användarens ändringar: egna titlar och texter, och utan dolda kapitel.
 * Det första kapitlet går inte att dölja, eftersom resan börjar där.
 * Varje kapitel får original ({ title, text }) så att ändringen kan ångras, och edited.
 */
export function applyEdits(story, chapters) {
  const result = [];
  story.chapters.forEach((chapter, i) => {
    const edit = chapters[chapter.key] || {};
    if (edit.hidden && i > 0) return;
    result.push({
      ...chapter,
      title: edit.title || chapter.title,
      text: edit.text || chapter.text,
      original: { title: chapter.title, text: chapter.text },
      edited: !!(edit.title || edit.text),
    });
  });
  return { ...story, chapters: result };
}
