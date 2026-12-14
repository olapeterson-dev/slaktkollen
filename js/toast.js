// Korta meddelanden längst ner på sidan.

let timer;

/** Visar ett meddelande en kort stund. Ett nytt meddelande ersätter det förra. */
export function toast(text, duration = 2600) {
  const element = document.querySelector('#toast');
  element.textContent = text;
  element.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => element.hidden = true, duration);
}
