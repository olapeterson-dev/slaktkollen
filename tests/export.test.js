import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileName, saveFile } from '../js/saveFile.js';
import { imageScale } from '../js/TreeImage.js';

test('filnamnet innehåller dagens datum', () => {
  assert.equal(fileName('ged', new Date(2026, 0, 5)), 'slaktkollen-2026-01-05.ged');
});

test('trädets namn kan stå i filnamnet', () => {
  assert.equal(fileName('json', new Date(2026, 0, 5), ' Mammas släkt/1900! '), 'slaktkollen-mammas-släkt-1900-2026-01-05.json');
});

test('bilden är i dubbel storlek, men stora träd ryms inom webbläsarens gränser', () => {
  assert.equal(imageScale(1000, 800), 2);
  for (const [width, height] of [[40000, 1500], [1500, 40000], [12000, 12000], [200000, 3000]]) {
    const scale = imageScale(width, height);
    assert.ok(width * scale <= 16001 && height * scale <= 16001 && width * height * scale ** 2 <= 100_000_001);
  }
});

test('filen sparas där användaren väljer', async () => {
  let written, options;
  globalThis.window = {
    showSaveFilePicker: async o => {
      options = o;
      return { createWritable: async () => ({ write: async blob => { written = await blob.text(); }, close: async () => {} }) };
    },
  };
  assert.equal(await saveFile('0 HEAD\nÅsa', 'ged'), 'saved');
  assert.equal(written, '0 HEAD\nÅsa');
  assert.match(options.suggestedName, /^slaktkollen-.*\.ged$/);
});

test('inget sparas om användaren ångrar sig', async () => {
  globalThis.window = { showSaveFilePicker: async () => { throw Object.assign(new Error(), { name: 'AbortError' }); } };
  assert.equal(await saveFile('x', 'json'), 'cancelled');
});
