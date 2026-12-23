// Anteckningar: skiljer källorna från själva texten när en person visas. Det som är sparat ändras inte.

/** "Källa: farfars släktforskning." fram till meningens eller radens slut. En initial ("A. Berg") eller "s. 32" avslutar inte. */
const SOURCE = /(?<!\p{L})käll(?:a|or):[ \t]*(\S[^\n]*?)(?:(?<!(?<!\p{L})\p{L})\.(?=[ \t]+\p{Lu})|\.?[ \t]*$)/gimu;

/** Delar upp en anteckning i { text, sources }, t.ex. { text: 'Blev 95 år.', sources: ['farfars släktforskning'] }. */
export function splitNotes(notes) {
  const sources = [];
  const text = String(notes || '').replace(SOURCE, (_, source) => {
    if (!sources.includes(source)) sources.push(source);
    return '';
  });
  if (!sources.length) return { text: text.trim(), sources };
  const tidy = text.replace(/[ \t]+$/gm, '').replace(/^[ \t]+/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return { text: tidy, sources };
}
