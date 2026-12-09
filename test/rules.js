const path = require('path'), assert = require('assert');
const G = require(path.join(__dirname, '../public/game.js'));
const C = (r, s, id) => ({ id: id || r + s, rank: r, suit: s, joker: false });
const J = id => ({ id, joker: true, rank: 'JK' });
const mk = () => { const s = G.createGame(['A', 'B', 'C'], { limit: 101 }); s.turn = 0; s.phase = 'play'; s.mustUse = []; s.snap = null; return s; };
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('podjela 15/14/14 i prvi igrač ne izvlači', () => { const s = G.createGame(['A', 'B', 'C']); assert.deepEqual(s.hands.map(h => h.length), [15, 14, 14]); assert.equal(s.phase, 'play'); });
t('nizovi: A-2-3 i Q-K-A da, K-A-2 ne', () => {
  assert(G.analyze([C('A', '♥'), C('2', '♥'), C('3', '♥')]));
  assert(G.analyze([C('Q', '♥'), C('K', '♥'), C('A', '♥')]));
  assert(!G.analyze([C('K', '♥'), C('A', '♥'), C('2', '♥')]));
});
t('grupa: max 4, različite boje, najviše 1 džoker', () => {
  assert(!G.analyze([C('7', '♥'), C('7', '♥', 'x'), C('7', '♦')]));
  assert(!G.analyze([C('7', '♥'), C('7', '♦'), C('7', '♣'), C('7', '♠'), C('7', '♥', 'y')]));
  assert(!G.analyze([C('7', '♥'), J('j1'), J('j2')]));
  assert.equal(G.analyze([C('7', '♥'), C('7', '♦'), J('j1')]).value, 21);
});
t('otvaranje: 51 se računa ZBIROM više kombinacija u jednom potezu', () => {
  const s = mk(); s.hands[0] = [C('K', '♥'), C('K', '♦'), C('K', '♣'), C('Q', '♠'), C('Q', '♥'), C('Q', '♦'), C('3', '♣'), C('9', '♣')];
  let r = G.applyAction(s, 0, { type: 'meld', melds: [['K♥', 'K♦', 'K♣']] }); assert(!r.ok && /51/.test(r.error));
  r = G.applyAction(s, 0, { type: 'meld', melds: [['K♥', 'K♦', 'K♣'], ['Q♠', 'Q♥', 'Q♦']] }); assert(r.ok, r.error);
  assert.equal(r.state.melds.length, 2); assert(r.state.opened[0]);
});
t('ne možeš iznijeti sve karte (moraš zadržati kartu za odbacivanje)', () => {
  const s = mk(); s.opened[0] = true; s.hands[0] = [C('4', '♥'), C('4', '♦'), C('4', '♣')];
  assert(!G.applyAction(s, 0, { type: 'meld', melds: [['4♥', '4♦', '4♣']] }).ok);
});
t('zatvaranje džokerom je zabranjeno', () => {
  const s = mk(); s.opened[0] = true; s.hands[0] = [J('j1')];
  assert(!G.applyAction(s, 0, { type: 'discard', cardId: 'j1' }).ok);
});
t('zatvaranje iz ruke duplira kaznene bodove', () => {
  const s = mk(); s.hands[0] = [C('K', '♥'), C('K', '♦'), C('K', '♣'), C('Q', '♠'), C('Q', '♥'), C('Q', '♦'), C('9', '♣')];
  s.hands[1] = [C('2', '♥')]; s.hands[2] = [C('3', '♥')]; s.opened = [false, true, false];
  let r = G.applyAction(s, 0, { type: 'meld', melds: [['K♥', 'K♦', 'K♣'], ['Q♠', 'Q♥', 'Q♦']] }); assert(r.ok);
  r = G.applyAction(r.state, 0, { type: 'discard', cardId: '9♣' }); assert(r.ok && r.state.phase === 'roundOver');
  assert.deepEqual(r.state.result.points, [0, 4, 200]); assert(r.state.result.fromHand);
});
t('zamjena džokera samo tačnom kartom; džoker se mora iskoristiti', () => {
  const s = mk(); s.opened[0] = true; const run = G.analyze([C('5', '♥'), C('6', '♥'), J('jk')], 'low');
  s.melds = [{ id: 'm1', owner: 1, ...run }]; s.hands[0] = [C('7', '♥'), C('4', '♥'), C('9', '♣'), C('2', '♠')];
  assert(run.cards.find(c => c.joker).as.rank === '4');
  const need = run.cards.find(c => c.joker).as.rank, wrong = need === '7' ? '4♥' : '7♥', right = need + '♥';
  assert(!G.applyAction(s, 0, { type: 'swap', meldId: 'm1', cardId: wrong }).ok);
  const r = G.applyAction(s, 0, { type: 'swap', meldId: 'm1', cardId: right }); assert(r.ok, r.error);
  assert(!G.applyAction(r.state, 0, { type: 'discard', cardId: '9♣' }).ok);
});
t('odbačena karta se smije uzeti samo ako se odmah može iskoristiti', () => {
  const s = mk(); s.turn = 0; s.phase = 'draw'; s.opened[0] = false; s.hands[0] = [C('2', '♣'), C('9', '♦'), C('5', '♠')]; s.discard = [C('K', '♥')];
  const r = G.applyAction(s, 0, { type: 'draw', source: 'discard' }); assert(!r.ok);
  s.discard = [J('j9')]; assert(!G.applyAction(s, 0, { type: 'draw', source: 'discard' }).ok);
});
t('špil se ponovo miješa kad nestane', () => {
  const s = mk(); s.phase = 'draw'; s.stock = []; s.discard = [C('2', '♥'), C('3', '♥'), C('4', '♥')];
  const r = G.applyAction(s, 0, { type: 'draw', source: 'stock' }); assert(r.ok && r.state.stock.length === 1 && r.state.discard.length === 1);
});
t('klijent ne dobija špil niti tuđe karte', () => {
  const s = G.createGame(['A', 'B']); const v = G.view(s, 0);
  assert(!('stock' in v) && v.stockCount === s.stock.length && v.hands[1].every(c => c.hidden) && !v.snap);
});
t('maliciozni unos ne ruši engine', () => {
  const s = mk();
  for (const a of [null, 5, {}, { type: 'meld' }, { type: 'meld', melds: 'x' }, { type: 'meld', melds: [[1, 2, 3]] }, { type: 'layoff', meldId: {}, cardIds: 'a' }, { type: 'discard', cardId: {} }, { type: 'swap' }])
    assert.doesNotThrow(() => { const r = G.applyAction(s, 0, a); assert(!r.ok); });
});
t('dodavanje: As visoko na Q-K, 4. karta na grupu, 5. ne', () => {
  const s = mk(); s.opened[0] = true;
  s.melds = [{ id: 'm1', owner: 1, ...G.analyze([C('J', '♥'), C('Q', '♥'), C('K', '♥')]) }, { id: 'm2', owner: 1, ...G.analyze([C('7', '♥'), C('7', '♦'), C('7', '♣')]) }];
  s.hands[0] = [C('A', '♥'), C('7', '♠'), C('7', '♥', 'x2'), C('2', '♠')];
  let r = G.applyAction(s, 0, { type: 'layoff', meldId: 'm1', cardIds: ['A♥'] }); assert(r.ok, r.error);
  r = G.applyAction(r.state, 0, { type: 'layoff', meldId: 'm2', cardIds: ['7♠'] }); assert(r.ok, r.error);
  assert(!G.applyAction(r.state, 0, { type: 'layoff', meldId: 'm2', cardIds: ['x2'] }).ok);
});
t('džoker u grupi: zamjena samo kartom čija boja fali', () => {
  const s = mk(); s.opened[0] = true;
  s.melds = [{ id: 'm1', owner: 1, ...G.analyze([C('7', '♥'), C('7', '♦'), J('jk')]) }];
  s.hands[0] = [C('7', '♥', 'dup'), C('7', '♣'), C('9', '♠'), C('2', '♠')];
  assert(!G.applyAction(s, 0, { type: 'swap', meldId: 'm1', cardId: 'dup' }).ok);
  assert(G.applyAction(s, 0, { type: 'swap', meldId: 'm1', cardId: '7♣' }).ok);
});
t('niz sa džokerom: bodovi i nema K-A-2', () => {
  assert.equal(G.analyze([C('Q', '♠'), C('K', '♠'), J('j1')]).value, 31);
  assert(!G.analyze([C('K', '♠'), C('A', '♠'), C('2', '♠'), J('j1')]));
});
t('neotvoren igrač na kraju runde dobija 100, otvoren zbir karata', () => {
  const s = mk(); s.opened = [true, true, false]; s.hands[0] = [C('9', '♣')]; s.hands[1] = [C('K', '♥'), C('A', '♦')]; s.hands[2] = [C('2', '♥')];
  const r = G.applyAction(s, 0, { type: 'discard', cardId: '9♣' }); assert(r.ok);
  assert.deepEqual(r.state.result.points, [0, 21, 100]);
});
console.log(`\n${n} testova prošlo.`);
