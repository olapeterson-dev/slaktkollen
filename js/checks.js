// Letar efter sådant som nog är fel: konstiga årtal och personer som redan finns i trädet.
// Kontrollerna ger bara varningar. Användaren bestämmer själv om det stämmer.

import { gen, yr } from './utils.js';

const MAX_AGE = 120, MIN_PARENT_AGE = 12, MAX_MOTHER_AGE = 60;
const CIRCA = 5;   // "ca 1952" kan vara så här många år fel

/* ---------- årtal ---------- */

/** Tidigaste och senaste möjliga år, t.ex. "ca 1952" ger { min: 1947, max: 1957 }. Null om årtal saknas. */
export function yearRange(date) {
  const text = String(date || '').trim().toLowerCase();
  const found = text.match(/(?<!\d)\d{4}(?!\d)/g) || [yr(text)].filter(Boolean);
  if (!found.length) return null;
  const min = Math.min(...found), max = Math.max(...found);
  if (/^(före|innan)/.test(text)) return { min: -Infinity, max };
  if (/^efter/.test(text)) return { min, max: Infinity };
  if (/^(ca|cirka|omkring|runt)/.test(text) || text.includes('?')) return { min: min - CIRCA, max: max + CIRCA };
  if (/\d{4}-?tal/.test(text)) return { min, max: max + (max % 100 ? 9 : 99) };   // 1950-talet, 1800-talet
  return { min, max };
}

/** Sant för datum som inte finns, t.ex. 1952-02-31 eller 1952-13. */
export function isImpossibleDate(date) {
  const m = String(date || '').trim().match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return false;
  const month = +m[2], day = +(m[3] ?? 1);
  const daysInMonth = new Date(Date.UTC(+m[1], month, 0)).getUTCDate();
  return month < 1 || month > 12 || day < 1 || day > daysInMonth;
}

const isFullDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '');

/** Allt som ser konstigt ut med en persons årtal, även jämfört med föräldrar och barn. Ger en lista med texter. */
export function dateProblems(tree, id) {
  const person = tree.person(id), name = tree.name(id), problems = [];
  const birth = yearRange(person.birth), death = yearRange(person.death), thisYear = new Date().getFullYear();

  if (isImpossibleDate(person.birth)) problems.push(`${gen(name)} födelsedatum ${person.birth} finns inte`);
  if (isImpossibleDate(person.death)) problems.push(`${gen(name)} dödsdatum ${person.death} finns inte`);
  if (birth?.min > thisYear) problems.push(`${name} är född i framtiden`);
  if (death?.min > thisYear) problems.push(`${name} är död i framtiden`);
  if (birth && death) {
    const wrongDay = isFullDate(person.birth) && isFullDate(person.death) && person.death < person.birth;
    if (death.max < birth.min || wrongDay) problems.push(`${name} dog före sin egen födelse`);
    else if (death.min - birth.max > MAX_AGE) problems.push(`${name} blev mer än ${MAX_AGE} år`);
  }
  for (const home of person.homes || []) problems.push(...homeProblems(name, home, birth, death));
  for (const { id: partner, r } of tree.partners(id)) problems.push(...marriageProblems(name, tree.name(partner), r.married, birth, death));
  for (const { id: parent, r } of tree.parents(id)) problems.push(...parentProblems(tree, parent, id, r));
  for (const { id: child, r } of tree.children(id)) problems.push(...parentProblems(tree, id, child, r));
  return problems;
}

/** Ett vigseldatum som inte finns, eller som ligger före födelsen eller efter döden. */
function marriageProblems(name, partner, married, birth, death) {
  const wedding = yearRange(married);
  if (isImpossibleDate(married)) return [`Vigseldatumet ${married} finns inte`];
  if (wedding && birth && wedding.max < birth.min) return [`${name} gifte sig med ${partner} före sin egen födelse`];
  if (wedding && death && wedding.min > death.max) return [`${name} gifte sig med ${partner} efter sin död`];
  return [];
}

/** Ett boende som slutar innan det börjar, eller börjar före födelsen eller efter döden. */
function homeProblems(name, home, birth, death) {
  const from = yearRange(home.from), to = yearRange(home.to), problems = [];
  if (from && to && to.max < from.min) problems.push(`Boendet i ${home.place} slutar innan det börjar`);
  if (from && birth && from.max < birth.min) problems.push(`${name} bor i ${home.place} före sin födelse`);
  if (from && death && from.min > death.max) problems.push(`${name} flyttar till ${home.place} efter sin död`);
  return problems;
}

function parentProblems(tree, parentId, childId, rel) {
  if (rel.label && rel.label !== 'biologisk') return [];   // styv- och adoptivföräldrar kan ha vilken ålder som helst
  const parent = tree.person(parentId), parentName = tree.name(parentId), childName = tree.name(childId);
  const child = yearRange(tree.person(childId).birth), birth = yearRange(parent.birth), death = yearRange(parent.death);
  if (!child) return [];

  const problems = [], isMother = parent.sex === 'f';
  if (birth) {
    if (child.max < birth.min) problems.push(`${parentName} är född efter sitt barn ${childName}`);
    else if (child.max - birth.min < MIN_PARENT_AGE) problems.push(`${parentName} var yngre än ${MIN_PARENT_AGE} år när ${childName} föddes`);
    else if (isMother && child.min - birth.max > MAX_MOTHER_AGE) problems.push(`${parentName} var äldre än ${MAX_MOTHER_AGE} år när ${childName} föddes`);
  }
  // En far kan ha dött under graviditeten, alltså året före.
  if (death && death.max < child.min - (isMother ? 0 : 1)) problems.push(`${parentName} dog innan ${childName} föddes`);
  return problems;
}

/**
 * Problem som uppstår om personen sparas med de här uppgifterna och kopplingarna.
 * Det som redan var konstigt tas inte med, så att man inte får samma varning varje gång.
 */
export function newDateProblems(tree, person, relations = []) {
  tree.reindex();
  const before = tree.person(person.id) ? dateProblems(tree, person.id) : [];
  return dateProblems(tree.copyWith(person, relations), person.id).filter(text => !before.includes(text));
}

/* ---------- dubbletter ---------- */

/** Alla sätt att skriva namnet: förnamn eller tilltalsnamn, med dagens efternamn eller det från födseln. */
function nameVariants(person) {
  const clean = values => values.map(x => (x || '').trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
  const first = clean([person.first, person.call]), last = clean([person.last, person.birthName]);
  return (first.length ? first : ['']).flatMap(f => (last.length ? last : ['']).map(l => f + '|' + l));
}

/**
 * Letar efter någon med samma namn, där åren inte säger emot. Ger id eller null.
 * isPossible(id) avgör om personen alls kan vara den man lägger till.
 */
export function findDuplicate(tree, fields, isPossible = () => true) {
  const names = nameVariants(fields), differs = (a, b) => yr(a) && yr(b) && yr(a) !== yr(b);
  const matches = Object.values(tree.persons).filter(p =>
    !differs(p.birth, fields.birth) && !differs(p.death, fields.death) &&
    nameVariants(p).some(name => names.includes(name)) && isPossible(p.id));
  const sameYear = matches.find(p => yr(p.birth) && yr(p.birth) === yr(fields.birth));
  return (sameYear || matches[0])?.id || null;
}
