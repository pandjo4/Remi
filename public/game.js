/* REMI engine — zajednički za server i klijent (UMD). Čista logika, bez UI-a. */
(function (root) {
'use strict';
const SUITS = ['♥', '♦', '♣', '♠'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const OPEN_MIN = 51, OPEN_PENALTY = 100, JOKER_PTS = 25, MAX_RESHUFFLES = 3;

const rankN = r => r === 'A' ? 1 : r === 'J' ? 11 : r === 'Q' ? 12 : r === 'K' ? 13 : Number(r);
const val = r => r === 'A' ? 11 : (r === 'J' || r === 'Q' || r === 'K') ? 10 : Number(r);
const cardPts = c => c.joker ? JOKER_PTS : val(c.rank);
const posVal = p => p === 1 ? 1 : p === 14 ? 11 : p >= 11 ? 10 : p;
const posRank = p => (p === 1 || p === 14) ? 'A' : p === 11 ? 'J' : p === 12 ? 'Q' : p === 13 ? 'K' : String(p);
const badLeftover = left => left.length === 0 || (left.length === 1 && left[0].joker);
const ERR = error => ({ ok: false, error });

function deck() {
  const d = [];
  for (let pack = 0; pack < 2; pack++) for (const s of SUITS) for (const r of RANKS) d.push({ id: `${pack}-${s}-${r}`, suit: s, rank: r, joker: false });
  for (let i = 0; i < 4; i++) d.push({ id: `joker-${i}`, joker: true, rank: 'JK' });
  return d;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const strip = c => { if (!c.as) return c; const { as, ...r } = c; return r; };

/* ---------- Analiza kombinacije ----------
   Vraća null ako nije validna, inače { kind:'set'|'run', cards (poredane), value, jokerIdx, ... }.
   Pravila: min 3 karte; grupa = isti rang, različite boje, max 4; niz = ista boja, uzastopno,
   As nizak (A-2-3) ili visok (Q-K-A), nema K-A-2; max 1 džoker po kombinaciji. */
function analyze(cards, prefer) {
  const n = cards.length;
  if (n < 3 || n > 14) return null;
  const real = cards.filter(c => !c.joker), jk = n - real.length;
  if (jk > 1 || real.length < 2) return null;
  const joker = cards.find(c => c.joker);
  if (real.every(c => c.rank === real[0].rank)) {
    if (n > 4) return null;
    const suits = real.map(c => c.suit);
    if (new Set(suits).size !== suits.length) return null;
    const rank = real[0].rank, missing = SUITS.filter(s => !suits.includes(s));
    const ordered = real.slice().sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit)).map(strip);
    if (jk) ordered.push({ ...strip(joker), as: { rank, suit: missing.length === 1 ? missing[0] : null } });
    return { kind: 'set', rank, cards: ordered, value: n * val(rank), jokerIdx: jk ? ordered.length - 1 : -1 };
  }
  const suit = real[0].suit;
  if (!real.every(c => c.suit === suit)) return null;
  const rs = real.map(c => rankN(c.rank));
  if (new Set(rs).size !== rs.length) return null;
  const starts = []; for (let s = 1; s <= 15 - n; s++) starts.push(s);
  if (prefer !== 'low') starts.reverse();
  for (const s of starts) {
    const e = s + n - 1, slot = new Array(n).fill(null); let ok = true;
    for (const c of real) {
      let p = rankN(c.rank);
      if (c.rank === 'A') p = s === 1 ? 1 : (e === 14 ? 14 : 0);
      if (p < s || p > e || slot[p - s]) { ok = false; break; }
      slot[p - s] = c;
    }
    if (!ok) continue;
    let value = 0, jokerIdx = -1;
    const ordered = slot.map((c, i) => {
      value += posVal(s + i);
      if (c) return strip(c);
      jokerIdx = i; return { ...strip(joker), as: { rank: posRank(s + i), suit } };
    });
    return { kind: 'run', suit, start: s, cards: ordered, value, jokerIdx };
  }
  return null;
}
const canLayoff = (m, cards) => { const r = analyze(m.cards.concat(cards)); return !!r && r.cards.length === m.cards.length + cards.length; };
function canSwap(m, card) {
  if (!card || card.joker || m.jokerIdx < 0) return false;
  if (m.kind === 'set') return card.rank === m.rank && !m.cards.some((c, i) => i !== m.jokerIdx && c.suit === card.suit);
  if (card.suit !== m.suit) return false;
  const p = m.start + m.jokerIdx;
  return card.rank === 'A' ? (p === 1 || p === 14) : rankN(card.rank) === p;
}

/* ---------- Planer: najbolji skup kombinacija iz ruke (koriste ga botovi i provjera uzimanja odbačene) ---------- */
function planMelds(hand, opts = {}) {
  const n = hand.length, order = [];
  hand.forEach((c, i) => { if (!c.joker) order.push(i); });
  const mi = opts.must ? hand.findIndex(c => c.id === opts.must) : -1;
  const forced = mi >= 0 && !hand[mi].joker;
  if (forced) { order.splice(order.indexOf(mi), 1); order.unshift(mi); }
  const memo = new Map(); let budget = opts.budget || 2500;
  const firstFree = b => { for (const i of order) if (!(b & (1 << i))) return i; return -1; };
  function cands(i, blocked) {
    const c = hand[i], out = [], free = k => !(blocked & (1 << k));
    const jk = hand.findIndex((x, k) => x.joker && free(k));
    const others = [];
    for (const s of SUITS) {
      if (s === c.suit) continue;
      const k = hand.findIndex((x, kk) => kk !== i && !x.joker && x.rank === c.rank && x.suit === s && free(kk));
      if (k >= 0) others.push(k);
    }
    for (let mask = 1; mask < (1 << others.length); mask++) {
      const sel = others.filter((_, b) => mask & (1 << b));
      if (sel.length >= 2) out.push([i, ...sel]);
      if (jk >= 0 && sel.length <= 2) out.push([i, ...sel, jk]);
    }
    const byRank = {};
    hand.forEach((x, k) => { if (!x.joker && x.suit === c.suit && free(k)) { const r = rankN(x.rank); if (k === i || byRank[r] === undefined) byRank[r] = k; } });
    const posIdx = new Array(15).fill(-1);
    for (let p = 2; p <= 13; p++) if (byRank[p] !== undefined) posIdx[p] = byRank[p];
    if (byRank[1] !== undefined) { posIdx[1] = byRank[1]; posIdx[14] = byRank[1]; }
    for (const pi of (c.rank === 'A' ? [1, 14] : [rankN(c.rank)]))
      for (let a = 1; a <= pi; a++) for (let b = pi; b <= 14; b++) {
        if (b - a + 1 < 3 || (a === 1 && b === 14)) continue;
        let miss = 0; const idxs = [];
        for (let p = a; p <= b; p++) { if (posIdx[p] >= 0) idxs.push(posIdx[p]); else if (++miss > 1) break; }
        if (miss > 1) continue;
        if (miss === 1) { if (jk < 0) continue; idxs.push(jk); }
        out.push(idxs);
      }
    return out;
  }
  function f(blocked) {
    const i = firstFree(blocked);
    if (i < 0) return { v: 0, m: [] };
    if (memo.has(blocked)) return memo.get(blocked);
    budget--;
    let best = (forced && i === mi) ? { v: -Infinity, m: [] } : (() => { const r = f(blocked | (1 << i)); return { v: r.v, m: r.m }; })();
    if (budget > 0) for (const idxs of cands(i, blocked)) {
      const a = analyze(idxs.map(k => hand[k]));
      if (!a) continue;
      let b = blocked; idxs.forEach(k => { b |= 1 << k; });
      const r = f(b), v = r.v + a.value;
      if (v > best.v) best = { v, m: [{ idxs, value: a.value }, ...r.m] };
    }
    memo.set(blocked, best); return best;
  }
  const r = f(0);
  if (r.v === -Infinity) return null;
  return { total: r.v, melds: r.m.map(m => ({ ids: m.idxs.map(k => hand[k].id), value: m.value })) };
}
function canUseDiscard(s, p) {
  const top = s.discard[s.discard.length - 1];
  if (!top || top.joker) return false;
  const hand = s.hands[p].concat([top]);
  const own = s.hands[p];
  if (s.opened[p] && !badLeftover(own) && s.melds.some(m => canLayoff(m, [top]))) return true;
  const pl = planMelds(hand, { must: top.id });
  return !!pl && (s.opened[p] ? pl.melds.length > 0 : pl.total >= OPEN_MIN);
}

/* ---------- Stanje partije ---------- */
function say(s, t) { s.log.push(t); if (s.log.length > 40) s.log.splice(0, s.log.length - 40); }
function snapshot(s, p) { return { p, hand: s.hands[p].slice(), melds: structuredClone(s.melds), opened: s.opened[p], mustUse: s.mustUse.slice(), openedThisTurn: s.openedThisTurn }; }

function createGame(names, opts = {}) {
  const s = { names: names.slice(), n: names.length, limit: opts.limit ?? 201, round: 0, scores: names.map(() => 0), history: [], gameOver: false, champion: null, championTied: false, ready: [], log: [], meldSeq: 0, turnNo: 0 };
  startRound(s); return s;
}
function startRound(s) {
  s.round++;
  const n = s.n, d = shuffle(deck()), starter = (s.round - 1) % n;
  s.hands = s.names.map((_, i) => d.splice(0, i === starter ? 15 : 14));
  let top = null;
  while (!top) { top = d.pop(); if (top.joker) { d.unshift(top); top = null; } }
  Object.assign(s, { stock: d, discard: [top], melds: [], opened: s.names.map(() => false), turn: starter, starter, phase: 'play', mustUse: [], drawnFrom: null, openedThisTurn: false, ready: s.names.map(() => false), result: null, reshuffles: 0 });
  s.turnNo++; s.snap = snapshot(s, starter);
  say(s, `Runda ${s.round}: ${s.names[starter]} počinje (15 karata, bez izvlačenja).`);
}
function endRound(s, winner) {
  const fromHand = winner !== null && s.openedThisTurn, mult = fromHand ? 2 : 1;
  const points = s.hands.map((h, i) => i === winner ? 0 : (s.opened[i] ? h.reduce((a, c) => a + cardPts(c), 0) : OPEN_PENALTY) * mult);
  points.forEach((x, i) => { s.scores[i] += x; });
  s.history.push({ round: s.round, winner, points, fromHand });
  s.phase = 'roundOver'; s.snap = null; s.mustUse = [];
  s.result = { winner, points, fromHand };
  if (s.limit === 0 || s.scores.some(x => x >= s.limit)) {
    s.gameOver = true;
    const min = Math.min(...s.scores), tops = s.scores.map((x, i) => x === min ? i : -1).filter(i => i >= 0);
    s.champion = tops.includes(winner) ? winner : tops[0]; s.championTied = tops.length > 1;
  }
  say(s, winner === null ? 'Runda je završena neriješeno (nestalo karata).' : `${s.names[winner]} je zatvorio rundu${fromHand ? ' iz ruke — dupli bodovi!' : '.'}`);
}
function view(s, viewer) {
  const v = { ...s };
  delete v.snap; delete v.stock;
  v.stockCount = s.stock.length;
  if (s.phase !== 'roundOver') v.hands = s.hands.map((h, i) => i === viewer ? h : h.map(() => ({ hidden: true })));
  v.canUndo = viewer === s.turn && s.phase === 'play' && !!s.snap && s.hands[viewer].map(c => c.id).join() !== s.snap.hand.map(c => c.id).join();
  return v;
}
const takeCards = (hand, ids) => {
  if (!Array.isArray(ids) || !ids.length || ids.length > 20 || ids.some(x => typeof x !== 'string') || new Set(ids).size !== ids.length) return null;
  const out = ids.map(id => hand.find(c => c.id === id));
  return out.every(Boolean) ? out : null;
};
const removeIds = (hand, ids) => { const set = new Set(ids); for (let i = hand.length - 1; i >= 0; i--) if (set.has(hand[i].id)) hand.splice(i, 1); };

function applyAction(state, p, a) {
  if (!a || typeof a !== 'object') return ERR('Neispravna akcija.');
  const s = structuredClone(state);
  if (a.type === 'ready') {
    if (s.phase !== 'roundOver' || s.gameOver) return ERR('Sada nije vrijeme za to.');
    s.ready[p] = true;
    if (s.ready.every(Boolean)) startRound(s);
    return { ok: true, state: s };
  }
  if (s.phase === 'roundOver') return ERR('Runda je završena.');
  if (s.turn !== p) return ERR('Nije tvoj potez.');
  const hand = s.hands[p], me = s.names[p];

  if (a.type === 'draw') {
    if (s.phase !== 'draw') return ERR('Već si izvukao kartu.');
    if (a.source === 'discard') {
      const top = s.discard[s.discard.length - 1];
      if (!top) return ERR('Nema odbačenih karata.');
      if (top.joker) return ERR('Džoker se ne može uzeti iz odbačenih karata.');
      if (!canUseDiscard(s, p)) return ERR(s.opened[p] ? 'Odbačenu kartu smiješ uzeti samo ako je možeš odmah iskoristiti.' : 'Odbačenu kartu smiješ uzeti samo ako njome odmah možeš otvoriti (51+ bodova).');
      hand.push(s.discard.pop()); s.mustUse = [hand[hand.length - 1].id]; s.drawnFrom = 'discard';
      say(s, `${me} je uzeo ${top.rank}${top.suit} iz odbačenih.`);
    } else {
      if (!s.stock.length) {
        if (s.discard.length <= 1 || s.reshuffles >= MAX_RESHUFFLES) { endRound(s, null); return { ok: true, state: s }; }
        const top = s.discard.pop(); s.stock = shuffle(s.discard); s.discard = [top]; s.reshuffles++;
        say(s, 'Špil je ponovo promiješan.');
      }
      hand.push(s.stock.pop()); s.mustUse = []; s.drawnFrom = 'stock';
      say(s, `${me} je izvukao kartu.`);
    }
    s.phase = 'play'; s.openedThisTurn = false; s.snap = snapshot(s, p);
    return { ok: true, state: s };
  }
  if (s.phase !== 'play') return ERR('Prvo izvuci kartu.');

  if (a.type === 'meld') {
    if (!Array.isArray(a.melds) || !a.melds.length || a.melds.length > 8) return ERR('Odaberi kombinaciju.');
    const all = a.melds.flat();
    const cardsAll = takeCards(hand, all);
    if (!cardsAll) return ERR('Neispravan odabir karata.');
    const analyses = [];
    for (const ids of a.melds) {
      const r = analyze(takeCards(hand, ids) || []);
      if (!r) return ERR('Jedna od kombinacija nije validna (grupa: isti rang, različite boje; niz: ista boja, uzastopno; max 1 džoker).');
      analyses.push(r);
    }
    const total = analyses.reduce((x, r) => x + r.value, 0);
    if (!s.opened[p] && total < OPEN_MIN) return ERR(`Za otvaranje treba najmanje ${OPEN_MIN} bodova, imaš ${total}.`);
    const left = hand.filter(c => !all.includes(c.id));
    if (badLeftover(left)) return ERR(left.length ? 'Ne možeš ostati samo sa džokerom — zadrži drugu kartu za zatvaranje.' : 'Moraš zadržati bar jednu kartu za odbacivanje (zatvaraš odbacivanjem).');
    removeIds(hand, all);
    analyses.forEach(r => s.melds.push({ id: `m${s.meldSeq++}`, owner: p, ...r }));
    if (!s.opened[p]) { s.opened[p] = true; s.openedThisTurn = true; }
    s.mustUse = s.mustUse.filter(id => hand.some(c => c.id === id));
    say(s, `${me} je iznio ${analyses.length > 1 ? analyses.length + ' kombinacije' : 'kombinaciju'} (${total} b).`);
    return { ok: true, state: s };
  }
  if (a.type === 'layoff') {
    if (!s.opened[p]) return ERR('Moraš se prvo otvoriti.');
    const m = s.melds.find(x => x.id === a.meldId), cards = takeCards(hand, a.cardIds);
    if (!m || !cards) return ERR('Neispravan odabir.');
    const merged = m.cards.concat(cards);
    let r = analyze(merged, a.side === 'low' ? 'low' : 'high');
    if (!r || r.cards.length !== merged.length) return ERR('Te karte se ne mogu dodati na ovu kombinaciju.');
    const left = hand.filter(c => !a.cardIds.includes(c.id));
    if (badLeftover(left)) return ERR('Moraš zadržati kartu za odbacivanje (ne može samo džoker).');
    removeIds(hand, a.cardIds); Object.assign(m, r, { id: m.id, owner: m.owner });
    s.mustUse = s.mustUse.filter(id => hand.some(c => c.id === id));
    say(s, `${me} je dodao ${cards.length > 1 ? cards.length + ' karte' : 'kartu'} na sto.`);
    return { ok: true, state: s };
  }
  if (a.type === 'swap') {
    if (!s.opened[p]) return ERR('Moraš se prvo otvoriti.');
    const m = s.melds.find(x => x.id === a.meldId), card = hand.find(c => c.id === a.cardId);
    if (!m || !card) return ERR('Neispravan odabir.');
    if (!canSwap(m, card)) return ERR('Ta karta ne može zamijeniti džoker u ovoj kombinaciji.');
    const joker = strip(m.cards[m.jokerIdx]);
    const r = analyze(m.cards.map((c, i) => i === m.jokerIdx ? card : c));
    if (!r) return ERR('Zamjena nije moguća.');
    const old = { ...m }; Object.assign(m, r, { id: m.id, owner: m.owner });
    hand.splice(hand.indexOf(card), 1); hand.push(joker);
    if (!s.melds.some(x => canLayoff(x, [joker])) && !planMelds(hand, { must: joker.id })) { Object.assign(m, old); return ERR('Taj džoker ne bi mogao biti iskorišten u ovom potezu.'); }
    s.mustUse.push(joker.id);
    say(s, `${me} je zamijenio džoker na stolu.`);
    return { ok: true, state: s };
  }
  if (a.type === 'undo') {
    if (!s.snap || s.snap.p !== p) return ERR('Nema šta poništiti.');
    const sn = s.snap;
    s.hands[p] = sn.hand.slice(); s.melds = structuredClone(sn.melds); s.opened[p] = sn.opened; s.mustUse = sn.mustUse.slice(); s.openedThisTurn = sn.openedThisTurn;
    say(s, `${me} je poništio potez.`);
    return { ok: true, state: s };
  }
  if (a.type === 'discard') {
    const card = hand.find(c => c.id === a.cardId);
    if (!card) return ERR('Odaberi kartu za odbacivanje.');
    const pending = hand.find(c => s.mustUse.includes(c.id));
    if (pending) return ERR(s.drawnFrom === 'discard' && pending.id === s.mustUse[0] ? 'Uzeo si odbačenu kartu — moraš je iskoristiti prije odbacivanja (ili poništi potez).' : 'Džoker sa stola moraš iskoristiti prije odbacivanja (ili poništi potez).');
    if (hand.length === 1 && card.joker) return ERR('Ne možeš zatvoriti džokerom.');
    hand.splice(hand.indexOf(card), 1); s.discard.push(card);
    if (!hand.length) { endRound(s, p); return { ok: true, state: s }; }
    say(s, `${me} je odbacio ${card.joker ? 'džoker' : card.rank + card.suit}.`);
    s.turn = (s.turn + 1) % s.n; s.phase = 'draw'; s.mustUse = []; s.drawnFrom = null; s.snap = null; s.openedThisTurn = false; s.turnNo++;
    return { ok: true, state: s };
  }
  return ERR('Nepoznata akcija.');
}

const api = { SUITS, RANKS, OPEN_MIN, OPEN_PENALTY, JOKER_PTS, val, rankN, cardPts, deck, shuffle, analyze, canLayoff, canSwap, planMelds, canUseDiscard, createGame, applyAction, view };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.RemiGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
