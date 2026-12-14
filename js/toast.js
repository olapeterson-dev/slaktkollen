// Korta meddelanden längst ner på sidan.

let timer;

/**
 * Visar ett meddelande en kort stund. Ett nytt meddelande ersätter det förra.
 * button är en knapp i meddelandet, { text, act }, där act är namnet på det som ska hända.
 */
export function toast(text, duration = 2600, button = null) {
  const element = document.querySelector('#toast');
  element.textContent = text;
  if (button) {
    const buttonElement = document.createElement('button');
    buttonElement.textContent = button.text;
    buttonElement.dataset.act = button.act;
    element.append(buttonElement);
  }
  element.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => element.hidden = true, duration);
}
