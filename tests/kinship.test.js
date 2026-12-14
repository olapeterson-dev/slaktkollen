import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './helpers/app.js';
import { createOriginal } from './helpers/original.js';
import { allTrees, bigFamily, buildTree, oddFamily } from './helpers/trees.js';

const app = createApp(bigFamily());
const expected = {
  far: 'far', mor: 'mor', farfar: 'farfar', farmor: 'farmor', morfar: 'morfar', mormor: 'mormor',
  farfarsFar: 'farfars far', farbror: 'farbror', faster: 'faster', morbror: 'morbror', moster: 'moster',
  kusin: 'kusin', syster: 'syster', halvbror: 'halvbror', systerson: 'systerson',
  son: 'son', dotter: 'dotter', sonson: 'sonson',
  fru: 'maka', svärfar: 'svärfar', svärmor: 'svärmor', svåger: 'svåger', systersMan: 'svåger', farsNya: 'styvmor',
  jag: 'samma person',
};
for (const [person, word] of Object.entries(expected)) {
  test(`${person} är min ${word}`, () => assert.equal(app.kinship('jag', person).term, word));
}

test('släktskapet blir rätt även åt andra hållet', () => {
  assert.equal(app.kinship('farmor', 'jag').term, 'sonson');
  assert.equal(app.kinship('halvbror', 'syster').term, 'halvsyster');
  assert.equal(app.kinship('mor', 'far').term, 'före detta make');
  assert.equal(app.kinship('svärfar', 'jag').term, 'svärson');
});

test('kusinbarn i samma led blir tremänningar', () => {
  const tree = buildTree([['rot', 'f'], ['a1', 'm'], ['b1', 'f'], ['a2', 'm'], ['b2', 'f'], ['a3', 'm'], ['b3', 'f']],
    [['parent', 'rot', 'a1'], ['parent', 'rot', 'b1'], ['parent', 'a1', 'a2'], ['parent', 'b1', 'b2'], ['parent', 'a2', 'a3'], ['parent', 'b2', 'b3']]);
  assert.equal(createApp(tree).kinship('a3', 'b3').term, 'tremänning');
});

test('kopplade syskon utan inlagda föräldrar', () => {
  const odd = createApp(oddFamily());
  assert.equal(odd.kinship('a', 'b').term, 'bror');
  assert.equal(odd.kinship('b', 'c').term, 'styvsyskon');
  assert.equal(odd.kinship('a', 'c').term, 'styvsyskon');   // mitt helsyskons styvsyskon
});

test('personer utan koppling ger inget släktskap', () => assert.equal(createApp(oddFamily()).kinship('a', 'g'), null));

test('en brors barn heter brorsson och brorsdotter', () => {
  const a = createApp(bigFamily());
  assert.equal(a.kinship('syster', 'son').term, 'brorsson');
  assert.equal(a.kinship('syster', 'dotter').term, 'brorsdotter');
  assert.equal(a.kinship('jag', 'systerson').term, 'systerson');
});

test('en person kan inte bli förälder till sin egen förfader', () => {
  const a = createApp(bigFamily()), count = () => Object.keys(a.getTree().rels).length, before = count();
  a.addRel('parent', 'jag', 'farfar', '');
  assert.equal(count(), before);
});

test('alla släktskap är exakt samma som i originalet', () => {
  for (const [name, tree] of allTrees()) {
    const now = createApp(tree), original = createOriginal(tree), ids = Object.keys(tree.persons);
    for (const a of ids) {
      // Originalet hittade inte syskons syskon. De andra ska vara som förut och stå först.
      const before = original.siblings(a);
      assert.deepEqual(now.siblings(a).slice(0, before.length), before, name);
      for (const b of ids) {
        // Originalet hittade inte släkt via syskon utan inlagda föräldrar, se siblings.test.js.
        if (name === 'udda kopplingar') continue;
        assert.deepEqual(now.kinship(a, b), original.kinship(a, b), `${name}: ${a}, ${b}`);
        assert.deepEqual(now.blood(a, b), original.blood(a, b), `${name}: ${a}, ${b}`);
      }
    }
  }
});
