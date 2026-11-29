"use strict";

/** Directed review edges. A triangle of mutual pairs is a ring. */
function findRingMembers(edges) {
  const forward = new Set();
  for (let i = 0; i < edges.length; i++) {
    const a = String(edges[i][0]);
    const b = String(edges[i][1]);
    if (a && b && a !== b) forward.add(a + "\0" + b);
  }
  const adj = new Map();
  forward.forEach((key) => {
    const parts = key.split("\0");
    const a = parts[0];
    const b = parts[1];
    if (!forward.has(b + "\0" + a)) return;
    if (a > b) return;
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  });
  const flagged = new Set();
  adj.forEach((neighbors, node) => {
    const list = Array.from(neighbors);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const n1 = list[i];
        const n2 = list[j];
        if (adj.has(n1) && adj.get(n1).has(n2)) {
          flagged.add(node);
          flagged.add(n1);
          flagged.add(n2);
        }
      }
    }
  });
  return Array.from(flagged);
}

module.exports = { findRingMembers };
