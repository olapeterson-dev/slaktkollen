import test from 'node:test';
import assert from 'node:assert/strict';
import { splitNotes } from '../js/notes.js';

const check = (name, notes, text, sources) => test(name, () => assert.deepEqual(splitNotes(notes), { text, sources }));
const FARFAR = 'farfars släktforskning';

check('bara en källa ger ingen text', 'Källa: farfars släktforskning.', '', [FARFAR]);
check('källan sist på raden', 'Blev 95 år. Källa: farfars släktforskning.', 'Blev 95 år.', [FARFAR]);
check('text efter källan är kvar', 'Källa: farfars släktforskning. Karins utskrift anger Hovås.', 'Karins utskrift anger Hovås.', [FARFAR]);
check('parentesen hör till källan', 'Dog där.\nKälla: farfars släktforskning (från Inga).', 'Dog där.', [FARFAR + ' (från Inga)']);
check('initialer och sidnummer avslutar inte källan', 'Källa: A. Berg, Morlanda E:3 s. 32. Bodde på ön.', 'Bodde på ön.', ['A. Berg, Morlanda E:3 s. 32']);
check('samma källa två gånger skrivs en gång', 'Källa: boken\nEtt.\nKälla: boken.\nKällor: kartan', 'Ett.', ['boken', 'kartan']);
check('ortnamn på -källa är ingen källa', 'Bodde i Nåkälla. Nåkälla: en gård.', 'Bodde i Nåkälla. Nåkälla: en gård.', []);
check('"Källa:" utan något efter är kvar', 'Källa:\nEtt.', 'Källa:\nEtt.', []);
check('tomma anteckningar', undefined, '', []);
