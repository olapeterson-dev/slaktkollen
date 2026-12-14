// Den kod som testas. Just nu är det originalet. När en del har flyttats
// till js/ byts den ut här, medan testerna är oförändrade.
import { createOriginal } from './original.js';

export function createApp(tree) {
  return createOriginal(tree);
}
