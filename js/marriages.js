// Vigseldatum: vilka kopplingar som kan ha ett, och förslag på datum som redan står i anteckningarna.

import { yearRange, isImpossibleDate } from './checks.js';

/** Kopplingar mellan partner som kan ha ett vigseldatum. Även skilda har varit gifta. */
export const canMarry = label => label === 'gift' || label === 'skild';

const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const MONTH = `(?:${MONTHS.join('|')})`;
const DATE = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2} ${MONTH} \\d{4}|\\d{4} den \\d{1,2} ${MONTH}|\\d{4})(?![\\d–-])`;
const NAME = '\\p{Lu}[\\p{L}-]*';
/** "gifta 1961-06-24", "Gift: 1829", "Gifte sig med Börta 6 april 1768", "gift 1928-03-10 med Aina" … */
const MENTION = new RegExp(
  `(?<!\\p{L})(?:gifta?(?: kvinna)?|gifte sig|vigda?|vigsel|giftermål):?\\s+(?:med (?<before>${NAME})(?: ${NAME})*\\s+)?`
  + `(?<about>(?:troligen|omkring|cirka|ca\\.?)\\s+)?(?<date>${DATE})(?:\\s+med (?<after>${NAME}))?`, 'giu');
/** Fortsättningen i "gift 1928-03-10 med Aina och 1945-11-19 med Stina". */
const NEXT = new RegExp(`^\\s+och\\s+(?<date>${DATE})\\s+med (?<after>${NAME})`, 'iu');

/** "3 augusti 1877" och "1877 den 3 augusti" blir "1877-08-03". */
function toDate(text, about) {
  const year = text.match(/\d{4}/)[0], month = MONTHS.findIndex(name => text.toLowerCase().includes(name));
  if (month < 0) return about ? 'ca ' + text : text;
  const day = text.replace(year, '').match(/\d{1,2}/)[0];
  return [year, String(month + 1).padStart(2, '0'), day.padStart(2, '0')].join('-');
}

/** Alla giftermål som nämns i en text: [{ date, name, quote }]. name är namnet efter "med", eller tomt. */
export function findMarriages(notes) {
  const text = String(notes || ''), found = [];
  for (const match of text.matchAll(MENTION)) {
    const { before, after, about, date } = match.groups;
    found.push({ date: toDate(date, about), name: before || after || '', quote: match[0] });
    let end = match.index + match[0].length, next;
    while ((next = text.slice(end).match(NEXT))) {
      found.push({ date: toDate(next.groups.date), name: next.groups.after, quote: next[0].trim().replace(/^och\s+/i, '') });
      end += next[0].length;
    }
  }
  return found.filter(x => !isImpossibleDate(x.date));
}

const isCalled = (person, name) => [person.first, person.call].join(' ').toLowerCase().split(/\s+/).includes(name.toLowerCase());

/**
 * Förslag för gifta par som saknar datum: [{ rel, date, unsure, sources: [{ id, quote }] }].
 * Har någon haft flera partner måste anteckningen säga med vem. unsure är sant när uppgifterna säger emot varandra.
 */
export function marriageSuggestions(tree) {
  const suggestions = [];
  for (const rel of Object.values(tree.rels)) {
    if (rel.type !== 'partner' || !canMarry(rel.label) || rel.married || !tree.person(rel.a) || !tree.person(rel.b)) continue;
    const found = [[rel.a, rel.b], [rel.b, rel.a]].flatMap(([id, other]) => {
      const onlyPartner = tree.partners(id).length === 1;
      return findMarriages(tree.person(id).notes)
        .filter(x => x.name ? isCalled(tree.person(other), x.name) : onlyPartner)
        .map(x => ({ ...x, id }));
    });
    if (!found.length) continue;
    const best = found.reduce((a, b) => b.date.length > a.date.length && !b.date.startsWith('ca') ? b : a);
    const { min, max } = yearRange(best.date);
    const agrees = ({ date }) => date === best.date
      || (!/^\d{4}-/.test(date) && yearRange(date).min <= max && yearRange(date).max >= min);
    suggestions.push({ rel, date: best.date, unsure: !found.every(agrees), sources: found.map(({ id, quote }) => ({ id, quote })) });
  }
  return suggestions.sort((a, b) => yearRange(a.date).min - yearRange(b.date).min);
}
