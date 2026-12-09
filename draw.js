/*
 * Lottning för Hemliga tomten.
 *
 * ids        – lista med deltagar-id
 * forbidden  – Set med strängar "givare>mottagare" som inte är tillåtna
 * noMutual   – om true får två personer inte ha fått varandra
 * rng        – slumpfunktion som ger tal i [0, 1)
 *
 * Returnerar ett objekt { givare: mottagare } eller null om det är omöjligt.
 */
(function (root) {
  'use strict';

  function allowed(forbidden, a, b) {
    return a !== b && !forbidden.has(a + '>' + b);
  }

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // Exakt kontroll (bipartit matchning) av att alla kan få någon,
  // utan hänsyn till regeln om att inte få varandra.
  function hasMatching(ids, forbidden) {
    const match = {}; // mottagare -> givare
    function augment(g, seen) {
      for (const r of ids) {
        if (!allowed(forbidden, g, r) || seen.has(r)) continue;
        seen.add(r);
        if (match[r] === undefined || augment(match[r], seen)) {
          match[r] = g;
          return true;
        }
      }
      return false;
    }
    for (const g of ids) {
      if (!augment(g, new Set())) return false;
    }
    return true;
  }

  function isValid(ids, forbidden, noMutual, assignment) {
    const used = new Set();
    for (const g of ids) {
      const r = assignment[g];
      if (r === undefined || !allowed(forbidden, g, r) || used.has(r)) return false;
      if (noMutual && assignment[r] === g) return false;
      used.add(r);
    }
    return used.size === ids.length;
  }

  // Sökning med bakåtspårning. Väljer alltid den givare som har
  // minst antal möjliga mottagare kvar.
  function search(ids, forbidden, noMutual, rng, maxSteps) {
    const assignment = {};
    const givenBy = {}; // mottagare -> givare
    let steps = 0;

    function candidates(g) {
      const out = [];
      for (const r of ids) {
        if (givenBy[r] !== undefined) continue;
        if (!allowed(forbidden, g, r)) continue;
        if (noMutual && assignment[r] === g) continue;
        out.push(r);
      }
      return out;
    }

    function receiversCoverable() {
      // Varje mottagare som är kvar måste kunna få en givare som är kvar.
      for (const r of ids) {
        if (givenBy[r] !== undefined) continue;
        let ok = false;
        for (const g of ids) {
          if (assignment[g] !== undefined) continue;
          if (!allowed(forbidden, g, r)) continue;
          if (noMutual && assignment[r] === g) continue;
          ok = true; break;
        }
        if (!ok) return false;
      }
      return true;
    }

    function rec(left) {
      if (left === 0) return true;
      if (++steps > maxSteps) throw new Error('för många steg');
      let best = null, bestCands = null;
      for (const g of ids) {
        if (assignment[g] !== undefined) continue;
        const c = candidates(g);
        if (bestCands === null || c.length < bestCands.length) {
          best = g; bestCands = c;
          if (c.length === 0) break;
        }
      }
      if (bestCands.length === 0) return false;
      shuffle(bestCands, rng);
      for (const r of bestCands) {
        assignment[best] = r; givenBy[r] = best;
        if (receiversCoverable() && rec(left - 1)) return true;
        delete assignment[best]; delete givenBy[r];
      }
      return false;
    }

    try {
      return rec(ids.length) ? Object.assign({}, assignment) : null;
    } catch (e) {
      return null;
    }
  }

  function draw(ids, forbidden, noMutual, rng) {
    rng = rng || Math.random;
    if (ids.length < 2) return null;
    if (!hasMatching(ids, forbidden)) return null;

    // Först: helt slumpmässiga försök (ger jämn fördelning när det finns
    // gott om möjligheter). Sedan: systematisk sökning.
    const tries = 3000;
    for (let t = 0; t < tries; t++) {
      const perm = shuffle(ids.slice(), rng);
      const a = {};
      ids.forEach((g, i) => { a[g] = perm[i]; });
      if (isValid(ids, forbidden, noMutual, a)) return a;
    }
    return search(ids, forbidden, noMutual, rng, 300000);
  }

  function feasible(ids, forbidden, noMutual) {
    if (ids.length < 2) return true; // inget att kontrollera än
    if (!hasMatching(ids, forbidden)) return false;
    if (!noMutual) return true;
    return search(ids, forbidden, noMutual, Math.random, 300000) !== null;
  }

  const api = { draw, feasible, isValid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SecretSanta = api;
})(this);
