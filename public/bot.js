/* REMI botovi — dijele engine sa serverom i klijentom (UMD). nextAction() vraća jednu akciju. */
(function (root) {
'use strict';
const G = root.RemiGame || (typeof require !== 'undefined' ? require('./game.js') : null);
const byId = (hand, id) => hand.find(c => c.id === id);
const pick = a => a[Math.floor(Math.random() * a.length)];

function synergy(c, hand) {
  let sc = 0;
  for (const o of hand) {
    if (o === c) continue;
    if (o.joker) { sc += 2; continue; }
    if (o.rank === c.rank && o.suit !== c.suit) sc += 5;
    else if (o.suit === c.suit) {
      let d = Math.abs(G.rankN(o.rank) - G.rankN(c.rank));
      if (c.rank === 'A' || o.rank === 'A') d = Math.min(d, 13 - d);
      if (d === 1) sc += 5; else if (d === 2) sc += 3;
    }
  }
  return sc;
}
function chooseDiscard(s, p, level) {
  const hand = s.hands[p], must = new Set(s.mustUse);
  let pool = hand.filter(c => !must.has(c.id));
  if (hand.length === 1) pool = pool.filter(c => !c.joker);
  if (!pool.length) return null;
  const real = pool.filter(c => !c.joker), cand = real.length ? real : pool;
  if (level === 'easy') return pick(cand).id;
  const w = level === 'hard' ? 3.2 : 2.2;
  let best = null, bs = -Infinity;
  for (const c of cand) {
    const sc = G.cardPts(c) - synergy(c, hand) * w + (level === 'medium' ? Math.random() * 4 : 0);
    if (sc > bs) { bs = sc; best = c; }
  }
  return best.id;
}
/* Ako plan bi potrošio sve karte (ili ostavio samo džoker), skrati ga. */
function trim(hand, melds, need, must) {
  const used = new Set(melds.flatMap(m => m.ids)), left = hand.filter(c => !used.has(c.id));
  if (left.length > 1 || (left.length === 1 && !left[0].joker)) return melds;
  let best = null;
  melds.forEach((m, mi) => {
    if (m.ids.length < 4) return;
    m.ids.forEach((id, k) => {
      if (id === must) return;
      const ids = m.ids.filter((_, j) => j !== k), a = G.analyze(ids.map(i => byId(hand, i)));
      if (!a) return;
      const total = melds.reduce((x, y, yi) => x + (yi === mi ? a.value : y.value), 0);
      const nl = left.concat([byId(hand, id)]);
      if (total >= need && !(nl.length === 1 && nl[0].joker) && (!best || total > best.total)) best = { total, mi, ids, value: a.value };
    });
  });
  if (best) return melds.map((m, i) => i === best.mi ? { ids: best.ids, value: best.value } : m);
  const droppable = melds.filter(m => !(must && m.ids.includes(must))).sort((x, y) => x.value - y.value);
  if (!droppable.length) return null;
  const rest = melds.filter(m => m !== droppable[0]);
  return rest.length && rest.reduce((x, y) => x + y.value, 0) >= need ? rest : null;
}
/* Provjera da bot, nakon uzimanja odbačene karte, stvarno može da je iskoristi (i poslije skraćivanja plana). */
function survives(s, p, top) {
  const hand = s.hands[p].concat([top]);
  const own = s.hands[p];
  if (s.opened[p] && own.length && !(own.length === 1 && own[0].joker) && s.melds.some(m => G.canLayoff(m, [top]))) return true;
  const pl = G.planMelds(hand, { must: top.id });
  if (!pl) return false;
  const melds = trim(hand, pl.melds, s.opened[p] ? 0 : G.OPEN_MIN, top.id);
  return !!melds && melds.some(m => m.ids.includes(top.id));
}
function nextAction(s, p, level = 'medium') {
  if (s.phase === 'roundOver') return { type: 'ready' };
  const hand = s.hands[p];
  if (s.phase === 'draw') {
    const top = s.discard[s.discard.length - 1];
    let take = false;
    if (top && !top.joker && level !== 'easy' && G.canUseDiscard(s, p) && survives(s, p, top)) take = level === 'hard' || Math.random() < 0.7;
    return { type: 'draw', source: take ? 'discard' : 'stock' };
  }
  const opened = s.opened[p], must = s.mustUse.find(id => byId(hand, id));
  if (!opened) {
    const pl = G.planMelds(hand, { must });
    if (pl && pl.total >= G.OPEN_MIN && !(level === 'easy' && Math.random() < 0.35)) {
      const melds = trim(hand, pl.melds, G.OPEN_MIN, must);
      if (melds) return { type: 'meld', melds: melds.map(m => m.ids) };
    }
  } else {
    if (must) {
      const mc = byId(hand, must), tgt = s.melds.find(m => G.canLayoff(m, [mc]));
      const rest = hand.filter(x => x.id !== must);
      if (tgt && rest.length && !(rest.length === 1 && rest[0].joker)) return { type: 'layoff', meldId: tgt.id, cardIds: [must] };
    }
    const pl = G.planMelds(hand, { must });
    if (pl && pl.melds.length) { const melds = trim(hand, pl.melds, 0, must); if (melds && melds.length) return { type: 'meld', melds: melds.map(m => m.ids) }; }
    if (hand.length > 1) {
      const order = hand.filter(c => !c.joker).sort((a, b) => G.cardPts(b) - G.cardPts(a));
      for (const c of order.concat(hand.filter(c => c.joker))) {
        const rest = hand.filter(x => x !== c);
        if (rest.length === 1 && rest[0].joker) continue;
        const m = s.melds.find(m => G.canLayoff(m, [c]));
        if (m) return { type: 'layoff', meldId: m.id, cardIds: [c.id] };
      }
    }
  }
  const d = chooseDiscard(s, p, level);
  return d ? { type: 'discard', cardId: d } : { type: 'undo' };
}
const api = { nextAction, chooseDiscard };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.RemiBot = api;
})(typeof window !== 'undefined' ? window : globalThis);
