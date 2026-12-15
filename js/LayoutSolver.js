// Räknar ut var korten ska stå i sidled när ordningen redan är bestämd.
//
// Varje "enhet" (ett kort, eller ett par som står ihop) har en önskad plats och en vikt. Villkoren
// säger att en enhet ska stå minst d pixlar till höger om en annan. Lösningen är den som ligger
// närmast de önskade platserna utan att bryta något villkor. Det är metoden "satisfy" ur
// VPSC (Dwyer, Marriott och Stuckey 2006): enheter som krockar slås ihop till block, som sedan
// står där deras enheter i medeltal vill stå.

/**
 * @param count       antal enheter
 * @param constraints [{ left, right, distance }]: x[right] ≥ x[left] + distance
 * @param targets     önskad plats för varje enhet
 * @param weights     hur viktigt det är för enheten att stå på sin önskade plats
 * @returns platserna, x för varje enhet
 */
export function satisfy(count, constraints, targets, weights) {
  const incoming = Array.from({ length: count }, () => []);
  const outgoing = Array.from({ length: count }, () => []);
  for (const c of constraints) {
    incoming[c.right].push(c);
    outgoing[c.left].push(c);
  }

  // Ett block: enheterna i det, var de står i blocket (offset) och var blocket står (position).
  const blockOf = [], offset = new Array(count).fill(0);
  const blocks = [];
  for (let i = 0; i < count; i++) {
    const block = { members: [i], weight: weights[i], weighted: weights[i] * targets[i] };
    block.position = targets[i];
    blocks.push(block);
    blockOf[i] = block;
  }
  const x = i => blockOf[i].position + offset[i];

  for (const v of topologicalOrder(count, outgoing, incoming)) {
    let block = blockOf[v];
    for (;;) {
      // Det villkor in i blocket som bryts mest.
      let worst = null, worstBy = 1e-6;
      for (const member of block.members) {
        for (const c of incoming[member]) {
          if (blockOf[c.left] === block) continue;
          const by = x(c.left) + c.distance - x(c.right);
          if (by > worstBy) { worst = c; worstBy = by; }
        }
      }
      if (!worst) break;
      // Slå ihop blocket med blocket till vänster, så att villkoret precis uppfylls.
      const target = blockOf[worst.left];
      const shift = offset[worst.left] + worst.distance - offset[worst.right];
      for (const member of block.members) {
        offset[member] += shift;
        blockOf[member] = target;
        target.members.push(member);
      }
      target.weight += block.weight;
      target.weighted += block.weighted - shift * block.weight;
      target.position = target.weighted / target.weight;
      block = target;
    }
  }
  return Array.from({ length: count }, (_, i) => x(i));
}

/** Enheterna i en ordning där alla villkor går från vänster till höger. Villkor i en cirkel hoppas över. */
function topologicalOrder(count, outgoing, incoming) {
  const remaining = incoming.map(list => list.length), order = [], queue = [];
  for (let i = 0; i < count; i++) if (!remaining[i]) queue.push(i);
  while (queue.length) {
    const i = queue.shift();
    order.push(i);
    for (const c of outgoing[i]) if (--remaining[c.right] === 0) queue.push(c.right);
  }
  for (let i = 0; i < count; i++) if (remaining[i] > 0) order.push(i);
  return order;
}

/** Sant om right går att nå från left genom villkoren, dvs. om ett nytt villkor right → left skulle bli en cirkel. */
export function reaches(outgoing, from, to) {
  const seen = new Set([from]), stack = [from];
  while (stack.length) {
    const i = stack.pop();
    if (i === to) return true;
    for (const c of outgoing[i] || []) if (!seen.has(c.right)) { seen.add(c.right); stack.push(c.right); }
  }
  return false;
}
