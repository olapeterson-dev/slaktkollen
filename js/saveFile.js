// Sparar en fil på användarens dator.

const MIME_TYPES = { ged: 'text/plain', json: 'application/json', png: 'image/png' };

/** Filnamn med dagens datum, t.ex. "slaktkollen-2026-12-14.ged", eller "slaktkollen-mammas-släkt-2026-12-14.ged". */
export function fileName(extension, date = new Date(), treeName = '') {
  const twoDigits = n => String(n).padStart(2, '0');
  const name = treeName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return `slaktkollen-${name ? name + '-' : ''}${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}.${extension}`;
}

/**
 * Sparar content (text eller en Blob) som en fil. I Chrome och Edge får man välja var filen ska ligga.
 * Andra webbläsare lägger den bland hämtade filer.
 * treeName är trädets namn, om det ska stå i filnamnet.
 * Ger 'saved', 'downloaded' eller 'cancelled'.
 */
export async function saveFile(content, extension, treeName = '') {
  const type = MIME_TYPES[extension], name = fileName(extension, new Date(), treeName);
  const blob = content instanceof Blob ? content : new Blob([content], { type });

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ accept: { [type]: ['.' + extension] } }],
      });
      const stream = await handle.createWritable();
      await stream.write(blob);
      await stream.close();
      return 'saved';
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelled';   // användaren stängde rutan
      // Rutan är inte tillåten här, t.ex. när appen ligger inuti en annan sida. Ladda ner i stället.
    }
  }

  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);   // nedladdningen måste hinna börja
  return 'downloaded';
}
