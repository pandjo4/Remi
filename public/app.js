/* REMI klijent: solo (lokalni botovi) + online (Socket.IO). Engine: game.js, botovi: bot.js */
(() => {
'use strict';
const G = RemiGame, BOT = RemiBot;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const BOT_NAMES = ['Mila', 'Dino', 'Lana'], LEVEL = { easy: 'LAKO', medium: 'SREDNJE', hard: 'TEŠKO' };

let mode = null, sock = null, session = null, room = null, solo = null, soloTimer = null;
let game = null, me = 0;
let selected = new Set(), staged = [], order = [], newCardId = null, scoresOpen = false;
let deadlineLocal = null, lastTurnKey = '', prevCounts = null;
let soundOn = LS.get('remi.sound', '1') !== '0', ac = null;

/* ---------- pomoćno ---------- */
function show(id) { const cur = document.querySelector('.screen.active'); if (cur && cur.id === id) return; document.querySelectorAll('.screen').forEach(x => x.classList.remove('active')); $(id).classList.add('active'); window.scrollTo(0, 0); }
let toastT; function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2800); }
function beep(f, d = .08, type = 'sine', v = .04) {
  if (!soundOn) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = f; g.gain.value = v; o.connect(g); g.connect(ac.destination);
    g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d); o.start(); o.stop(ac.currentTime + d);
  } catch {}
}
const sfx = {
  card: () => beep(520, .06), meld: () => { beep(440, .08); setTimeout(() => beep(660, .1), 70); },
  turn: () => { beep(660, .09); setTimeout(() => beep(880, .12), 90); }, err: () => beep(180, .15, 'square'),
  win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, .18), i * 120))
};
function syncSoundBtn() { $('sound-btn').textContent = soundOn ? '🔊' : '🔇'; }
function cardHTML(c, cls = '') {
  if (c.joker) return `<div class="card joker ${cls}" data-id="${c.id}"><span class="cr">★</span><span class="cm">JOKER</span>${c.as ? `<span class="as">${c.as.rank}${c.as.suit || ''}</span>` : ''}<span class="cr b">★</span></div>`;
  const red = c.suit === '♥' || c.suit === '♦';
  return `<div class="card ${red ? 'red' : ''} ${cls}" data-id="${c.id}"><span class="ci"><b>${c.rank}</b><i>${c.suit}</i></span><span class="cm">${c.suit}</span><span class="ci b"><b>${c.rank}</b><i>${c.suit}</i></span></div>`;
}
const cardById = id => game && game.hands[me].find(c => c.id === id);
const analysisOf = ids => { const cs = ids.map(cardById); return cs.every(Boolean) ? G.analyze(cs) : null; };
function meta(i) {
  if (mode === 'online' && room) { const p = room.players[i] || {}; return { name: p.name || '?', bot: p.bot, level: p.level, connected: p.connected !== false, left: p.left, auto: p.auto }; }
  return { name: game.names[i], bot: i > 0, level: solo && solo.levels[i], connected: true };
}

/* ---------- sortiranje ruke ---------- */
function syncOrder(hand) {
  const ids = hand.map(c => c.id), set = new Set(ids), have = new Set(order);
  const kept = order.filter(id => set.has(id)), added = ids.filter(id => !have.has(id));
  if (kept.length && added.length === 1) newCardId = added[0];
  order = kept.concat(added);
  if (!kept.length) sortHand('suit');
}
function sortHand(how) {
  const hand = game.hands[me], map = new Map(hand.map(c => [c.id, c]));
  const cards = order.map(id => map.get(id)).filter(Boolean);
  const key = c => c.joker ? [9, 99] : [G.SUITS.indexOf(c.suit), G.rankN(c.rank)];
  const bySuit = (a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1]; };
  const byRank = (a, b) => { const x = key(a), y = key(b); return x[1] - y[1] || x[0] - y[0]; };
  if (how === 'rank') cards.sort(byRank);
  else if (how === 'group') {
    const pl = G.planMelds(cards), used = new Set(), out = [];
    if (pl) pl.melds.forEach(m => m.ids.forEach(id => { used.add(id); out.push(map.get(id)); }));
    order = out.concat(cards.filter(c => !used.has(c.id)).sort(bySuit)).map(c => c.id); return;
  } else cards.sort(bySuit);
  order = cards.map(c => c.id);
}

/* ---------- crtanje stola ---------- */
function render() {
  if (!game) return;
  const hand = game.hands[me], myTurn = game.turn === me && game.phase !== 'roundOver';
  syncOrder(hand);
  const ids = new Set(hand.map(c => c.id));
  selected = new Set([...selected].filter(id => ids.has(id)));
  if (!myTurn || game.phase !== 'play' || game.opened[me]) staged = [];
  staged = staged.filter(m => m.every(id => ids.has(id)));
  const stagedIds = new Set(staged.flat());
  stagedIds.forEach(id => selected.delete(id));

  $('round-number').textContent = game.round;
  $('limit-label').textContent = game.limit ? `DO ${game.limit} BODOVA` : 'JEDNA RUNDA';
  $('my-score').textContent = game.scores[me] || 0;
  $('stock-count').textContent = game.stockCount;
  $('discard-count').textContent = game.discard.length;

  const top = game.discard[game.discard.length - 1];
  const canTake = myTurn && game.phase === 'draw' && G.canUseDiscard(game, me);
  $('draw-discard').innerHTML = top ? cardHTML(top) : '<span class="empty">prazno</span>';
  $('draw-discard').className = 'pile discard-pile' + (canTake ? ' glow' : '') + (myTurn && game.phase === 'draw' ? ' ready' : '');
  $('draw-stock').className = 'pile back-card' + (myTurn && game.phase === 'draw' ? ' glow ready' : '');
  $('draw-stock').disabled = $('draw-discard').disabled = !(myTurn && game.phase === 'draw');

  $('opponents').innerHTML = game.names.map((_, i) => {
    if (i === me) return '';
    const m = meta(i), n = game.hands[i].length;
    const tags = (m.bot ? `<span class="badge">BOT${m.level ? ' · ' + LEVEL[m.level] : ''}</span>` : '') + (game.opened[i] ? '<span class="badge open">OTVOREN</span>' : '')
      + (m.left ? '<span class="badge">NAPUSTIO</span>' : !m.connected ? '<span class="badge">OFFLINE</span>' : m.auto ? '<span class="badge">AUTO</span>' : '');
    return `<div class="opponent ${game.turn === i && game.phase !== 'roundOver' ? 'active-player' : ''} ${!m.connected || m.left ? 'off' : ''}"><strong>${esc(m.name)}${tags}</strong><small>${n} karata · ${game.scores[i]} b</small><div class="backs">${Array.from({ length: Math.min(7, n) }, () => '<i class="mini-back"></i>').join('')}</div></div>`;
  }).join('');

  const canLay = myTurn && game.phase === 'play' && game.opened[me];
  $('meld-area').innerHTML = game.melds.length ? game.melds.map(m => `<div class="meld ${canLay ? 'target' : ''}" data-id="${m.id}"><small><span>${esc(game.names[m.owner])}</span><span>${m.kind === 'set' ? 'GRUPA' : 'NIZ'} · ${m.value}</span></small><div class="meld-cards">${m.cards.map(c => cardHTML(c, 'sm')).join('')}</div></div>`).join('') : '<div class="empty-table">Ovdje će se pojaviti izložene kombinacije</div>';

  renderStaging();
  const visible = order.filter(id => !stagedIds.has(id)), map = new Map(hand.map(c => [c.id, c]));
  $('hand').innerHTML = visible.map(id => { const c = map.get(id); return cardHTML(c, `${selected.has(id) ? 'sel' : ''} ${game.mustUse.includes(id) && myTurn ? 'must' : ''} ${id === newCardId ? 'fresh' : ''}`).replace('class="card', 'draggable="true" class="card'); }).join('');
  newCardId = null;
  $('hand-count').textContent = `${hand.length} karata`;
  updateSelInfo();

  let msg;
  if (game.phase === 'roundOver') msg = 'Runda je završena.';
  else if (!myTurn) msg = `Na potezu je ${meta(game.turn).name}…`;
  else if (game.phase === 'draw') msg = 'Tvoj potez: izvuci kartu iz špila' + (canTake ? ' ili uzmi odbačenu (svijetli, možeš je iskoristiti).' : '.');
  else if (game.mustUse.some(id => ids.has(id))) msg = 'Moraš iskoristiti označenu kartu (u kombinaciji ili na stolu), pa odbaci jednu.';
  else if (!game.opened[me]) msg = 'Za otvaranje treba 51+ bodova: dodaj kombinacije u otvaranje, ili odbaci kartu.';
  else msg = 'Iznesi kombinacije, dodaj karte na sto, pa odbaci jednu kartu.';
  $('turn-banner').textContent = msg;

  const play = myTurn && game.phase === 'play', sel = [...selected].map(cardById).filter(Boolean);
  const validSel = sel.length >= 3 && !!G.analyze(sel);
  $('meld-btn').disabled = !(play && validSel);
  $('meld-btn').textContent = game.opened[me] ? 'Položi kombinaciju' : 'Dodaj u otvaranje';
  $('discard-btn').disabled = !(play && sel.length === 1);
  $('mv-left').disabled = $('mv-right').disabled = selected.size !== 1;
  $('undo-btn').disabled = !(play && (game.canUndo || staged.length));
  $('game-log').textContent = game.log.slice(-4).join('  ·  ');
  renderRoundModal();

  const tk = `${game.round}:${game.turnNo}`;
  if (tk !== lastTurnKey) { lastTurnKey = tk; if (myTurn && prevCounts) sfx.turn(); }
  const counts = { melds: game.melds.length, disc: game.discard.length, stock: game.stockCount };
  if (prevCounts) { if (counts.melds > prevCounts.melds) sfx.meld(); else if (counts.disc !== prevCounts.disc || counts.stock !== prevCounts.stock) sfx.card(); }
  prevCounts = counts;
}
function updateSelInfo() {
  const el = $('sel-info'), cs = [...selected].map(cardById).filter(Boolean);
  if (!cs.length) { el.textContent = ''; el.className = 'sel-info'; return; }
  const a = cs.length >= 3 ? G.analyze(cs) : null;
  if (a) { el.textContent = `✓ ${a.kind === 'set' ? 'Grupa' : 'Niz'} · ${a.value} bodova`; el.className = 'sel-info good'; }
  else { el.textContent = `${cs.length} označeno` + (cs.length >= 3 ? ' · nije validna kombinacija' : ''); el.className = 'sel-info' + (cs.length >= 3 ? ' bad' : ''); }
}
function renderStaging() {
  const box = $('staging');
  if (!staged.length) { box.hidden = true; return; }
  const total = staged.reduce((x, ids) => x + ((analysisOf(ids) || {}).value || 0), 0);
  box.hidden = false;
  box.innerHTML = `<div class="staging-head"><span>Otvaranje: <b class="${total >= G.OPEN_MIN ? 'ok' : ''}">${total}</b> / ${G.OPEN_MIN} bodova</span><span><button class="btn ghost" data-stg="clear">Vrati karte</button> <button class="btn primary" data-stg="open" ${total >= G.OPEN_MIN ? '' : 'disabled'}>Otvori sa ${total} b</button></span></div>`
    + `<div class="staging-melds">${staged.map((ids, i) => `<div class="meld" data-i="${i}" title="Klikni da vratiš u ruku"><div class="meld-cards">${((analysisOf(ids) || { cards: [] }).cards).map(c => cardHTML(c, 'sm')).join('')}</div></div>`).join('')}</div>`;
}

/* ---------- krug runde / bodovi ---------- */
function renderRoundModal() {
  const modal = $('round-modal'), over = game && game.phase === 'roundOver';
  if (!game || (!over && !scoresOpen)) { modal.hidden = true; delete modal.dataset.won; return; }
  const n = game.names.length, r = game.result;
  let html = '';
  if (over) {
    html += `<h2>${game.gameOver ? 'Kraj partije' : `Runda ${game.round} završena`}</h2>`;
    html += `<p class="muted">${r.winner === null ? 'Neriješeno, nestalo je karata.' : `${esc(game.names[r.winner])} je zatvorio rundu${r.fromHand ? ' <b style="color:var(--gold)">iz ruke, dupli bodovi!</b>' : '.'}`}</p>`;
    if (game.gameOver) html += `<div class="champ">🏆 ${esc(game.names[game.champion])} pobjeđuje${game.championTied ? ' (izjednačeno)' : ''}!</div>`;
  } else html += '<button class="modal-x" data-close="round-modal">✕</button><h2>Bodovi</h2><p class="muted">Pobjeđuje ko ima najmanje bodova.</p>';
  html += `<table class="score-table"><tr><th>Runda</th>${game.names.map(x => `<th>${esc(x)}</th>`).join('')}</tr>`
    + game.history.map(h => `<tr><td>${h.round}${h.fromHand ? ' ×2' : ''}</td>${h.points.map((p, i) => `<td class="${h.winner === i ? 'win' : ''}">${p}</td>`).join('')}</tr>`).join('')
    + `<tr class="total"><td>Ukupno</td>${game.scores.map(x => `<td>${x}</td>`).join('')}</tr></table>`;
  if (over) {
    html += '<div class="leftovers">' + game.hands.map((h, i) => (h.length ? `<div class="leftover"><b>${esc(game.names[i])}</b>: ${game.opened[i] ? 'u ruci' : 'nije se otvorio (kazna 100)'}<div class="row">${h.map(c => cardHTML(c, 'sm')).join('')}</div></div>` : '')).join('') + '</div>';
    html += '<div class="modal-actions">';
    if (!game.gameOver) {
      const waiting = game.names.filter((_, i) => !game.ready[i] && !meta(i).bot).map(x => esc(x));
      html += `<span class="muted small">${game.ready[me] ? 'Čekamo: ' + (waiting.join(', ') || '…') : ''}</span><button class="btn primary" data-act="ready" ${game.ready[me] ? 'disabled' : ''}>Sljedeća runda →</button>`;
    } else {
      html += '<button class="btn ghost" data-act="exit">Izlaz</button>';
      if (mode === 'solo' || (room && room.hostIndex === me)) html += '<button class="btn primary" data-act="rematch">Nova partija</button>';
      else html += '<span class="muted small">Domaćin pokreće novu partiju…</span>';
    }
    html += '</div>';
    if (game.gameOver && !modal.dataset.won) { modal.dataset.won = '1'; sfx.win(); }
    if (!game.gameOver) delete modal.dataset.won;
  } else html += '<div class="modal-actions"><button class="btn primary" data-close="round-modal">Zatvori</button></div>';
  $('round-box').innerHTML = html; modal.hidden = false;
}

/* ---------- akcije ---------- */
function act(a) { if (mode === 'online') { if (sock) sock.emit('game-action', a); } else soloAct(a); }
function soloAct(a) {
  const r = G.applyAction(solo.state, 0, a);
  if (!r.ok) { toast(r.error); sfx.err(); return; }
  solo.state = r.state; soloUpdate();
}
$('draw-stock').onclick = () => act({ type: 'draw', source: 'stock' });
$('draw-discard').onclick = () => act({ type: 'draw', source: 'discard' });
$('hand').addEventListener('click', e => {
  const el = e.target.closest('.card'); if (!el || !game) return;
  const id = el.dataset.id; selected.has(id) ? selected.delete(id) : selected.add(id); render();
});
$('hand').addEventListener('dblclick', e => {
  const el = e.target.closest('.card'); if (!el || !game || game.turn !== me || game.phase !== 'play') return;
  act({ type: 'discard', cardId: el.dataset.id });
});
let dragId = null;
$('hand').addEventListener('dragstart', e => { const el = e.target.closest('.card'); if (el) { dragId = el.dataset.id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch {} } });
$('hand').addEventListener('dragover', e => { if (dragId) e.preventDefault(); });
$('hand').addEventListener('drop', e => {
  e.preventDefault(); const el = e.target.closest('.card');
  if (dragId && el && el.dataset.id !== dragId) { order = order.filter(x => x !== dragId); order.splice(order.indexOf(el.dataset.id), 0, dragId); render(); }
  dragId = null;
});
$('meld-btn').onclick = () => {
  const ids = order.filter(id => selected.has(id)), a = analysisOf(ids);
  if (!a) return toast('Ove karte ne čine validnu kombinaciju.');
  if (game.opened[me]) return act({ type: 'meld', melds: [ids] });
  staged.push(ids); selected.clear(); render();
};
$('staging').addEventListener('click', e => {
  const b = e.target.closest('[data-stg]'), m = e.target.closest('.meld[data-i]');
  if (b && b.dataset.stg === 'open') return act({ type: 'meld', melds: staged });
  if (b && b.dataset.stg === 'clear') { staged = []; render(); return; }
  if (m) { staged.splice(Number(m.dataset.i), 1); render(); }
});
$('discard-btn').onclick = () => { if (selected.size !== 1) return toast('Označi tačno jednu kartu za odbacivanje.'); act({ type: 'discard', cardId: [...selected][0] }); };
$('undo-btn').onclick = () => { if (staged.length) { staged = []; render(); if (!game.canUndo) return; } act({ type: 'undo' }); };
$('meld-area').addEventListener('click', e => {
  const el = e.target.closest('.meld'); if (!el || !game) return;
  if (game.turn !== me || game.phase !== 'play') return toast('Nije tvoj potez.');
  if (!game.opened[me]) return toast('Prvo se moraš otvoriti (51+ bodova).');
  const ids = order.filter(id => selected.has(id));
  if (!ids.length) return toast('Označi karte iz ruke koje želiš dodati.');
  const meld = game.melds.find(m => m.id === el.dataset.id), cards = ids.map(cardById);
  if (e.target.closest('.card.joker')) {
    if (ids.length === 1 && G.canSwap(meld, cards[0])) return act({ type: 'swap', meldId: meld.id, cardId: ids[0] });
    return toast('Za zamjenu džokera označi tačno onu kartu koju džoker predstavlja (ista boja i rang).');
  }
  if (!G.canLayoff(meld, cards) && ids.length === 1 && G.canSwap(meld, cards[0])) return toast('Ta karta zamjenjuje džokera. Klikni direktno na džokera.');
  const r = el.getBoundingClientRect();
  act({ type: 'layoff', meldId: meld.id, cardIds: ids, side: (e.clientX - r.left) < r.width * .4 ? 'low' : 'high' });
});
function moveSel(d) { const ids = [...selected]; if (ids.length !== 1) return; const i = order.indexOf(ids[0]), j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; render(); }
$('mv-left').onclick = () => moveSel(-1); $('mv-right').onclick = () => moveSel(1);
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('rules-modal').hidden = true; if (scoresOpen) { scoresOpen = false; renderRoundModal(); } } });
['suit', 'rank', 'group'].forEach(k => { $('sort-' + k).onclick = () => { if (game) { sortHand(k); render(); } }; });
document.addEventListener('click', e => {
  const c = e.target.closest('[data-close]'); if (c) { if (c.dataset.close === 'round-modal') scoresOpen = false; $(c.dataset.close).hidden = true; if (c.dataset.close === 'round-modal') renderRoundModal(); }
  const a = e.target.closest('[data-act]'); if (!a) return;
  if (a.dataset.act === 'ready') act({ type: 'ready' });
  if (a.dataset.act === 'exit') exitToHome(true);
  if (a.dataset.act === 'rematch') { if (mode === 'solo') startSolo(); else sock.emit('rematch'); }
});
$('scores-btn').onclick = () => { scoresOpen = true; renderRoundModal(); };
$('rules-btn').onclick = $('rules-link').onclick = e => { e.preventDefault(); $('rules-modal').hidden = false; };
$('sound-btn').onclick = () => { soundOn = !soundOn; LS.set('remi.sound', soundOn ? '1' : '0'); syncSoundBtn(); if (soundOn) sfx.card(); };
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m && m.id === 'rules-modal') m.hidden = true; }));

/* ---------- solo ---------- */
const nameInput = $('player-name'); nameInput.value = LS.get('remi.name', '');
const myName = () => (nameInput.value.trim() || 'Igrač');
function saveSolo() { if (!solo) return; if (solo.state.gameOver && solo.state.phase === 'roundOver') LS.del('remi.solo'); else LS.set('remi.solo', JSON.stringify({ state: solo.state, levels: solo.levels, names: solo.names })); }
function resetUi() { selected.clear(); staged = []; order = []; newCardId = null; lastTurnKey = ''; prevCounts = null; scoresOpen = false; $('round-modal').hidden = true; delete $('round-modal').dataset.won; }
function startSolo() {
  const n = Number($('bot-count').value), level = $('bot-level').value, limit = Number($('solo-limit').value);
  LS.set('remi.name', nameInput.value.trim());
  const names = [myName(), ...BOT_NAMES.slice(0, n)];
  solo = { state: G.createGame(names, { limit }), levels: [null, ...Array(n).fill(level)], names };
  mode = 'solo'; me = 0; resetUi(); show('table'); soloUpdate();
}
function resumeSolo() {
  try {
    const d = JSON.parse(LS.get('remi.solo', 'null')); if (!d || !d.state) return;
    solo = d; mode = 'solo'; me = 0; resetUi(); show('table'); soloUpdate();
  } catch { LS.del('remi.solo'); }
}
function soloUpdate() {
  game = G.view(solo.state, 0); saveSolo(); render(); soloDrive();
}
function soloDrive() {
  clearTimeout(soloTimer);
  const s = solo.state;
  if (s.phase === 'roundOver') {
    if (s.gameOver) return;
    let cur = s;
    for (let i = 1; i < cur.n; i++) if (!cur.ready[i] && cur.phase === 'roundOver') { const r = G.applyAction(cur, i, { type: 'ready' }); if (r.ok) cur = r.state; }
    if (cur !== s) { solo.state = cur; game = G.view(cur, 0); saveSolo(); render(); }
    return;
  }
  if (s.turn === 0) return;
  const p = s.turn;
  soloTimer = setTimeout(() => {
    if (mode !== 'solo' || solo.state !== s) return;
    let a = BOT.nextAction(s, p, solo.levels[p]), r = G.applyAction(s, p, a);
    if (!r.ok) r = G.applyAction(s, p, s.phase === 'draw' ? { type: 'draw', source: 'stock' } : { type: 'undo' });
    if (!r.ok) { const c = s.hands[p].find(x => !s.mustUse.includes(x.id)); r = c ? G.applyAction(s, p, { type: 'discard', cardId: c.id }) : r; }
    if (r.ok) { solo.state = r.state; soloUpdate(); }
  }, 850);
}
$('solo-start').onclick = startSolo;
$('resume-solo').onclick = resumeSolo;
function refreshResume() { $('resume-box').hidden = !LS.get('remi.solo', null); }

/* ---------- online ---------- */
function loadSession() { try { return JSON.parse(LS.get('remi.session', 'null')); } catch { return null; } }
function saveSession(s) { session = s; s ? LS.set('remi.session', JSON.stringify(s)) : LS.del('remi.session'); }
function connBanner(on) { $('conn-banner').classList.toggle('show', on); }
function setNet(ok) { const el = $('net-status'); if (!el) return; el.textContent = ok ? 'Server povezan' : 'Server se budi, sačekaj koji trenutak…'; el.className = 'net-status' + (ok ? ' ok' : ''); }
function initSocket() {
  if (typeof io !== 'function') return;
  setNet(false);
  sock = io({ reconnection: true, reconnectionDelay: 800, reconnectionDelayMax: 5000 });
  sock.on('connect', () => { setNet(true); connBanner(false); if (session) sock.emit('rejoin', session); });
  sock.on('disconnect', () => { setNet(false); if (mode === 'online') connBanner(true); });
  sock.on('connect_error', () => { setNet(false); if (mode === 'online') connBanner(true); });
  sock.on('joined', d => { saveSession({ code: d.code, pid: d.pid }); mode = 'online'; });
  sock.on('rejoin-failed', () => { saveSession(null); if (mode === 'online') { toast('Soba više ne postoji.'); exitToHome(false); } });
  sock.on('kicked', () => { saveSession(null); toast('Domaćin te je uklonio iz sobe.'); exitToHome(false); });
  sock.on('replaced', () => { saveSession(null); toast('Ova igra je otvorena u drugom prozoru.'); exitToHome(false); });
  sock.on('game-error', m => { toast(m); sfx.err(); });
  sock.on('room-state', onRoomState);
}
function onRoomState(s) {
  mode = 'online'; room = s; me = s.myIndex;
  deadlineLocal = s.deadline ? s.deadline - s.serverNow + Date.now() : null;
  if (!s.started) { game = null; renderLobby(); show('lobby'); return; }
  const first = !game;
  game = s.game;
  if (first) { resetUi(); }
  show('table'); render();
}
function renderLobby() {
  $('room-code').textContent = room.code;
  const host = room.hostIndex === room.myIndex;
  $('players-list').innerHTML = room.players.map((p, i) => `<div class="player-row"><span><span class="dot ${p.connected ? '' : 'off'}"></span>${esc(p.name)}${p.isHost ? ' · HOST' : ''}${p.bot ? ` · BOT ${LEVEL[p.level] || ''}` : ''}</span><span><small>${i === room.myIndex ? 'TI' : p.bot ? '' : 'IGRAČ'}</small>${host && i !== room.myIndex ? `<button class="x" data-rm="${i}" title="Ukloni">✕</button>` : ''}</span></div>`).join('');
  $('lobby-status').textContent = `${room.players.length}/4 igrača u sobi`;
  $('host-controls').style.display = host ? 'grid' : 'none';
  $('start-online').style.display = host ? 'block' : 'none';
  $('start-online').disabled = room.players.length < 2;
  $('set-limit').value = String(room.settings.limit); $('set-time').value = String(room.settings.turnTime);
  $('add-bot').disabled = room.players.length >= 4;
  $('guest-info').textContent = host ? '' : `Pravila sobe: ${room.settings.limit ? 'do ' + room.settings.limit + ' bodova' : 'jedna runda'}, ${room.settings.turnTime ? room.settings.turnTime + ' s po potezu' : 'bez limita za potez'}. Čeka se domaćin da počne.`;
}
$('players-list').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) sock.emit('remove-player', { index: Number(b.dataset.rm) }); });
const sendSettings = () => sock.emit('set-settings', { limit: Number($('set-limit').value), turnTime: Number($('set-time').value) });
$('set-limit').onchange = $('set-time').onchange = sendSettings;
$('add-bot').onclick = () => sock.emit('add-bot', { level: $('add-level').value });
const needSock = () => { if (!sock || !sock.connected) { toast('Server se još budi ili nema veze. Probaj za par sekundi.'); return false; } return true; };
$('create-room').onclick = () => { if (!needSock()) return; LS.set('remi.name', nameInput.value.trim()); sock.emit('create-room', { name: myName() }); };
$('join-room').onclick = () => { if (!needSock()) return; const code = $('join-code').value.trim(); if (code.length < 5) return toast('Upiši kod sobe od 5 znakova.'); LS.set('remi.name', nameInput.value.trim()); sock.emit('join-room', { code, name: myName() }); };
$('join-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('join-room').click(); });
$('start-online').onclick = () => sock.emit('start-game');
$('copy-code').onclick = () => navigator.clipboard?.writeText(room.code).then(() => toast('Kod sobe je kopiran!')).catch(() => toast('Kod sobe: ' + room.code));
$('copy-link').onclick = () => { const link = location.origin + '/?room=' + encodeURIComponent(room.code); navigator.clipboard?.writeText(link).then(() => toast('Pozivni link je kopiran!')).catch(() => toast(link)); };
$('back-home').onclick = () => { if (sock) sock.emit('leave-room'); saveSession(null); exitToHome(false); };
$('leave-game').onclick = () => {
  if (mode === 'online') { if (!confirm('Napustiti partiju? Bot će igrati umjesto tebe.')) return; sock.emit('leave-room'); saveSession(null); exitToHome(false); }
  else exitToHome(false);
};
function exitToHome() {
  clearTimeout(soloTimer); mode = null; game = null; room = null; solo = null; connBanner(false);
  $('round-modal').hidden = true; show('home'); refreshResume();
}

/* ---------- tajmer poteza ---------- */
setInterval(() => {
  const el = $('timer'); if (!el) return;
  if (mode !== 'online' || !deadlineLocal || !game || game.phase === 'roundOver') { el.textContent = ''; return; }
  const left = Math.max(0, Math.ceil((deadlineLocal - Date.now()) / 1000));
  el.textContent = `⏱ ${left}s`; el.className = left <= 10 ? 'low' : '';
}, 500);

/* ---------- start ---------- */
syncSoundBtn(); refreshResume();
const invited = new URLSearchParams(location.search).get('room');
if (invited) { $('join-code').value = invited.toUpperCase().slice(0, 5); }
session = loadSession(); initSocket();
if (session && sock) toast('Povezivanje na tvoju sobu…');
})();
