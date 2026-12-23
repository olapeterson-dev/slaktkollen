import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FamilyTree } from '../js/FamilyTree.js';
import { findMarriages, marriageSuggestions } from '../js/marriages.js';
import { dateProblems } from '../js/checks.js';
import { fromGedcom, fromJSON, toGedcom, toJSON } from '../js/Gedcom.js';
import { createShareLink, readShareLink } from '../js/shareLink.js';
import { buildTree } from './helpers/trees.js';

const load = data => {
  const tree = new FamilyTree();
  tree.load(data);
  return tree;
};
const dates = text => findMarriages(text).map(x => x.date);
const suggested = tree => marriageSuggestions(tree).map(x => [x.rel.a, x.rel.b, x.date, x.unsure]);

test('vigseldatum hittas i anteckningar', () => {
  for (const [text, date] of [
    ['gifta 1961-06-24', '1961-06-24'], ['född 1850 i Hanhals, gift 1877.', '1877'], ['Gift: 1829. På 1860-talet', '1829'],
    ['gifta troligen 1832', 'ca 1832'], ['Lysning: 15 juli 1877. Vigsel: 3 augusti 1877.', '1877-08-03'],
    ['Gifte sig med Börta 6 April 1768.', '1768-04-06'], ['gift 1901 den 13 december.', '1901-12-13'],
    ['Giftermål: 17 april 1843 i Fjärås', '1843-04-17'], ['gifta 1757 i Röra', '1757'], ['Gift kvinna 1929-12-28', '1929-12-28'],
  ]) assert.deepEqual(dates(text), [date], text);
});

test('annat än vigslar tas inte med', () => {
  for (const text of ['Ogift. Bodde i Horred 1991.', 'Var gift (makan f. 1922-04-11)', 'andra uppgifter 1991', 'gift tre gånger', 'gifta 1961-13-40', '', undefined]) {
    assert.deepEqual(dates(text), [], text);
  }
});

test('flera giftermål i samma mening hör till rätt partner', () => {
  const tree = load(buildTree([
    ['erik', 'm', { first: 'Erik', notes: 'Gift 1928-03-10 med Aina och 1945-11-19 med Stina.' }],
    ['aina', 'f', { first: 'Aina Elisabet' }], ['stina', 'f', { first: 'Stina Vera' }],
  ], [['partner', 'erik', 'aina', 'gift'], ['partner', 'erik', 'stina', 'gift']]));
  assert.deepEqual(suggested(tree), [['erik', 'aina', '1928-03-10', false], ['erik', 'stina', '1945-11-19', false]]);
});

test('utan namn gissas inte vem det gäller när någon har haft flera partner', () => {
  const tree = load(buildTree([['a', 'm', { notes: 'gifta 1900' }], ['b', 'f'], ['c', 'f']], [['partner', 'a', 'b', 'gift'], ['partner', 'a', 'c', 'gift']]));
  assert.deepEqual(suggested(tree), []);
});

test('det exakta datumet väljs, och motsägelser markeras', () => {
  const couple = (one, two, label = 'gift') => load(buildTree([['a', 'm', { notes: one }], ['b', 'f', { notes: two }]], [['partner', 'a', 'b', label]]));
  assert.deepEqual(suggested(couple('gift 1877', 'Vigsel: 3 augusti 1877')), [['a', 'b', '1877-08-03', false]]);
  assert.deepEqual(suggested(couple('gifta 1915-11-03', 'gifta 1915-08-14')), [['a', 'b', '1915-11-03', true]]);
  assert.deepEqual(suggested(couple('gift 1877', '', 'sambo')), []);
});

test('vigseldatumet följer med i GEDCOM, säkerhetskopia och länk', async () => {
  for (const [label, married] of [['gift', '1961-06-24'], ['skild', 'ca 1832'], ['gift', '1877']]) {
    const data = buildTree([['a', 'm', { first: 'A' }], ['b', 'f', { first: 'B' }]], [['partner', 'a', 'b', label]]);
    Object.values(data.rels)[0].married = married;
    const tree = load(data);
    const relOf = items => items.find(([collection]) => collection === 'rels')[1];
    const link = await readShareLink(new URL(await createShareLink(tree, '', 'https://example.org/')).hash);
    for (const rel of [relOf(fromGedcom(toGedcom(tree))), relOf(fromJSON(toJSON(tree))), Object.values(link.tree.rels)[0]]) {
      assert.deepEqual([rel.label, rel.married], [label, married]);
    }
  }
});

test('vigseldatum skrivs under MARR', () => {
  const data = buildTree([['a', 'm'], ['b', 'f']], [['partner', 'a', 'b', 'gift']]);
  Object.values(data.rels)[0].married = '1961-06-24';
  assert.match(toGedcom(load(data)), /1 MARR\n2 DATE 24 JUN 1961/);
});

test('konstiga vigseldatum ger en varning', () => {
  const data = buildTree([['a', 'm', { birth: '1900', death: '1950' }], ['b', 'f']], [['partner', 'a', 'b', 'gift']]);
  const problems = married => {
    Object.values(data.rels)[0].married = married;
    return dateProblems(load(data), 'a').length;
  };
  assert.deepEqual(['1925', '1890', '1960', '1925-02-31'].map(problems), [0, 1, 1, 1]);
});
