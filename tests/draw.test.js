// Kör med: node tests/draw.test.js
const assert = require('assert');
const { draw, feasible, isValid } = require('../draw.js');
const { encode, decode } = require('../link.js');

const ids = n => Array.from({ length: n }, (_, i) => 'p' + i);
const F = pairs => new Set(pairs.map(([a, b]) => a + '>' + b));

// Utan undantag fungerar det för alla storlekar >= 2 (>= 3 med noMutual).
for (let n = 2; n <= 30; n++) {
  for (const nm of [false, true]) {
    if (nm && n < 3) { assert.strictEqual(feasible(ids(n), new Set(), true), false); continue; }
    for (let k = 0; k < 20; k++) {
      const a = draw(ids(n), new Set(), nm);
      assert.ok(a && isValid(ids(n), new Set(), nm, a), `n=${n} nm=${nm}`);
    }
  }
}

// Undantag respekteras.
{
  const p = ids(4);
  const f = F([['p0', 'p1'], ['p1', 'p0'], ['p2', 'p3'], ['p3', 'p2']]);
  for (let k = 0; k < 200; k++) {
    const a = draw(p, f, true);
    assert.ok(isValid(p, f, true, a));
  }
}

// Omöjligt: någon har ingen att ge till.
{
  const p = ids(3);
  assert.strictEqual(feasible(p, F([['p0', 'p1'], ['p0', 'p2']]), false), false);
  assert.strictEqual(draw(p, F([['p0', 'p1'], ['p0', 'p2']]), false), null);
}

// Omöjligt: ingen kan ge till p2.
{
  const p = ids(3);
  assert.strictEqual(feasible(p, F([['p0', 'p2'], ['p1', 'p2']]), false), false);
}

// 3 personer, noMutual: bara de två 3-cyklerna. Ett undantag p0>p1 lämnar p0>p2>p1>p0.
{
  const p = ids(3);
  const f = F([['p0', 'p1']]);
  assert.strictEqual(feasible(p, f, true), true);
  const a = draw(p, f, true);
  assert.deepStrictEqual(a, { p0: 'p2', p2: 'p1', p1: 'p0' });
  // Ömsesidigt undantag p0<>p1 gör det omöjligt med noMutual.
  assert.strictEqual(feasible(p, F([['p0', 'p1'], ['p1', 'p0']]), true), false);
}

// Mycket begränsat stort fall: varje person får bara ge till nästa.
{
  const n = 25, p = ids(n), pairs = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    if (i !== j && j !== (i + 1) % n) pairs.push(['p' + i, 'p' + j]);
  const f = F(pairs);
  const a = draw(p, f, true);
  assert.ok(a && isValid(p, f, true, a));
  for (let i = 0; i < n; i++) assert.strictEqual(a['p' + i], 'p' + ((i + 1) % n));
}

// Ungefär jämn fördelning för 4 personer utan undantag.
{
  const counts = {};
  const N = 9000;
  for (let k = 0; k < N; k++) { const r = draw(ids(4), new Set(), false).p0; counts[r] = (counts[r] || 0) + 1; }
  for (const r of ['p1', 'p2', 'p3']) assert.ok(Math.abs(counts[r] - N / 3) < N * 0.05, JSON.stringify(counts));
}

// Länkkodning: fram och tillbaka, och namnet syns inte i klartext.
{
  const data = { g: 'Julen 2026', f: 'Åsa', t: 'Örjan Ström', p: '200', r: 1 };
  const code = encode(data);
  assert.deepStrictEqual(decode(code), data);
  assert.ok(/^[A-Za-z0-9_-]+$/.test(code));
  assert.ok(!code.includes('rjan') && !Buffer.from(code, 'base64').toString().includes('Ström'));
  assert.notStrictEqual(encode(data), code, 'varje länk ska se olika ut');
  assert.strictEqual(decode('trasig!!'), null);
}

console.log('Alla tester gick igenom ✓');
