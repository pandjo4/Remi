'use strict';
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const G = require('./public/game.js');
const B = require('./public/bot.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, pingInterval: 10000, pingTimeout: 20000, maxHttpBufferSize: 1e5 });
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: true }));

const rooms = new Map();
const MAX_ROOMS = 300, MAX_PLAYERS = 4;
const LIMITS = [0, 101, 201, 301], TURN_TIMES = [0, 45, 90, 120];
const BOT_NAMES = ['Mila', 'Dino', 'Lana', 'Emir', 'Sara', 'Tarik', 'Amra', 'Kenan'];
const ACTIONS = new Set(['draw', 'meld', 'layoff', 'swap', 'undo', 'discard', 'ready']);
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

app.get('/health', (_, res) => res.json({ ok: true, game: 'remi-online', rooms: rooms.size }));

const newCode = () => { let c; do { c = Array.from({ length: 5 }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join(''); } while (rooms.has(c)); return c; };
const newPid = () => crypto.randomBytes(12).toString('hex');
const cleanName = x => String(x || '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const isAuto = p => p.bot || p.left || !p.connected || p.auto;
const humans = room => room.players.filter(p => !p.bot);
const touch = room => { room.lastActive = Date.now(); };

function uniqueName(room, base) {
  let name = base || 'Igrač', i = 2;
  const taken = n => room.players.some(p => p.name.toLowerCase() === n.toLowerCase());
  while (taken(name)) name = `${base || 'Igrač'} ${i++}`;
  return name;
}
function emitRoom(room) {
  const players = room.players.map(p => ({ name: p.name, bot: p.bot, level: p.level || null, connected: p.bot ? true : p.connected, left: !!p.left, auto: !p.bot && !!p.auto && !p.left, isHost: p.pid === room.hostPid }));
  const hostIndex = room.players.findIndex(p => p.pid === room.hostPid);
  room.players.forEach((p, i) => {
    if (p.bot || !p.socketId || !p.connected) return;
    io.to(p.socketId).emit('room-state', {
      code: room.code, players, settings: room.settings, started: !!room.state, myIndex: i, hostIndex,
      game: room.state ? G.view(room.state, i) : null,
      deadline: room.dl ? room.dl.at : null, serverNow: Date.now()
    });
  });
}
function clearTimers(room) { clearTimeout(room.tBot); clearTimeout(room.tTurn); clearTimeout(room.tReady); }
function destroyRoom(room) { clearTimers(room); rooms.delete(room.code); }

/* ---- upravljanje potezima: botovi, odsutni igrači, tajmer ---- */
function schedule(room) {
  clearTimers(room);
  const s = room.state;
  if (!s) { room.dl = null; return; }
  if (s.phase === 'roundOver') {
    room.dl = null;
    if (s.gameOver) return;
    let changed = false;
    for (let i = 0; i < room.players.length; i++) {
      const st = room.state;
      if (st.phase !== 'roundOver') break;
      if (!st.ready[i] && isAuto(room.players[i])) { const r = G.applyAction(st, i, { type: 'ready' }); if (r.ok) { room.state = r.state; changed = true; } }
    }
    if (changed) emitRoom(room);
    if (room.state.phase !== 'roundOver') return schedule(room);
    room.dl = { key: 'ro' + room.state.round, at: Date.now() + 30000 };
    room.tReady = setTimeout(() => {
      const st = room.state; if (!st || st.phase !== 'roundOver' || st.gameOver) return;
      let cur = st;
      for (let i = 0; i < cur.n; i++) { if (cur.phase !== 'roundOver') break; if (!cur.ready[i]) { const r = G.applyAction(cur, i, { type: 'ready' }); if (r.ok) cur = r.state; } }
      room.state = cur; emitRoom(room); schedule(room);
    }, 30000);
    return;
  }
  const pl = room.players[s.turn], key = s.round + ':' + s.turnNo;
  if (isAuto(pl)) {
    room.dl = null;
    room.tBot = setTimeout(() => botStep(room), pl.bot ? 900 + Math.random() * 700 : 1500);
    return;
  }
  if (room.settings.turnTime > 0) {
    if (!room.dl || room.dl.key !== key) room.dl = { key, at: Date.now() + room.settings.turnTime * 1000 };
    room.tTurn = setTimeout(() => onTimeout(room, key), Math.max(0, room.dl.at - Date.now()));
  } else room.dl = null;
}
function botStep(room) {
  const s = room.state;
  if (!s || s.phase === 'roundOver') return schedule(room);
  const p = s.turn, pl = room.players[p];
  if (!isAuto(pl)) return schedule(room);
  let act;
  try { act = B.nextAction(s, p, pl.bot ? pl.level : 'medium'); } catch (e) { console.error('bot error', e); act = null; }
  let r = act ? G.applyAction(s, p, act) : { ok: false };
  if (!r.ok) {
    room.botFails = (room.botFails || 0) + 1;
    const hand = s.hands[p], fallback = s.phase === 'draw' ? { type: 'draw', source: 'stock' } : { type: 'undo' };
    r = G.applyAction(s, p, fallback);
    if (!r.ok && s.phase === 'play') { const c = hand.find(x => !s.mustUse.includes(x.id)); if (c) r = G.applyAction(s, p, { type: 'discard', cardId: c.id }); }
    if (!r.ok || room.botFails > 8) { console.error('bot stuck in room', room.code, act, r.error); return; }
  } else room.botFails = 0;
  room.state = r.state; touch(room); emitRoom(room); schedule(room);
}
function onTimeout(room, key) {
  const s = room.state;
  if (!s || s.phase === 'roundOver' || key !== s.round + ':' + s.turnNo) return;
  const p = s.turn, pl = room.players[p];
  pl.misses = (pl.misses || 0) + 1;
  if (pl.misses >= 2) pl.auto = true;
  let cur = s;
  for (let i = 0; i < 40 && cur.phase !== 'roundOver' && cur.turn === p; i++) {
    const act = B.nextAction(cur, p, 'medium'), r = G.applyAction(cur, p, act);
    if (!r.ok) break; cur = r.state;
  }
  cur.log.push(`(${cur.names[p]} nije stigao, odigrano automatski)`);
  room.state = cur; emitRoom(room); schedule(room);
}

/* ---- sobe i igrači ---- */
function removeFromLobby(room, idx) {
  const [gone] = room.players.splice(idx, 1);
  if (gone && gone.pid === room.hostPid) { const nh = humans(room).find(p => p.connected); room.hostPid = nh ? nh.pid : null; }
  if (!humans(room).length) destroyRoom(room);
}
function leaveRoom(socket) {
  const { code, pid } = socket.data || {};
  const room = rooms.get(code); socket.data = {};
  if (code) socket.leave(code);
  if (!room) return;
  const idx = room.players.findIndex(p => p.pid === pid);
  if (idx < 0) return;
  if (!room.state) { removeFromLobby(room, idx); if (rooms.has(code)) emitRoom(room); return; }
  const pl = room.players[idx]; pl.left = true; pl.connected = false; pl.socketId = null;
  if (pl.pid === room.hostPid) { const nh = humans(room).find(p => !p.left && p.connected); if (nh) room.hostPid = nh.pid; }
  if (humans(room).every(p => p.left)) return destroyRoom(room);
  emitRoom(room); schedule(room);
}
function attach(room, pl, socket) {
  pl.socketId = socket.id; pl.connected = true; pl.auto = false; pl.misses = 0; pl.left = false;
  socket.join(room.code); socket.data = { code: room.code, pid: pl.pid };
  socket.emit('joined', { code: room.code, pid: pl.pid });
}

io.on('connection', socket => {
  socket.data = {};
  let tokens = 40, last = Date.now();
  const on = (ev, fn) => socket.on(ev, (...args) => {
    const now = Date.now(); tokens = Math.min(40, tokens + (now - last) / 100); last = now;
    if (tokens < 1) return; tokens--;
    try { fn(...args); } catch (e) { console.error(`handler ${ev} failed`, e); socket.emit('game-error', 'Greška na serveru. Pokušaj ponovo.'); }
  });
  const ctx = () => {
    const room = rooms.get(socket.data.code); if (!room) return {};
    const idx = room.players.findIndex(p => p.pid === socket.data.pid);
    return idx < 0 ? {} : { room, idx, pl: room.players[idx] };
  };
  const isHost = (room, pl) => room && pl && room.hostPid === pl.pid;
  const err = m => socket.emit('game-error', m);

  on('create-room', (d = {}) => {
    if (rooms.size >= MAX_ROOMS) return err('Server je trenutno pun. Pokušaj kasnije.');
    if (socket.data.code) leaveRoom(socket);
    const room = { code: newCode(), players: [], hostPid: null, settings: { limit: 201, turnTime: 0 }, state: null, dl: null, lastActive: Date.now() };
    const pl = { pid: newPid(), name: cleanName(d.name) || 'Igrač', connected: true, bot: false };
    room.players.push(pl); room.hostPid = pl.pid; rooms.set(room.code, room);
    attach(room, pl, socket); emitRoom(room);
  });
  on('join-room', (d = {}) => {
    const room = rooms.get(String(d.code || '').trim().toUpperCase());
    if (!room) return err('Soba ne postoji. Provjeri kod.');
    if (room.state) return err('Partija je već počela.');
    if (room.players.length >= MAX_PLAYERS) return err('Soba je puna (maksimalno 4 igrača).');
    if (socket.data.code) leaveRoom(socket);
    const pl = { pid: newPid(), name: uniqueName(room, cleanName(d.name) || 'Igrač'), connected: true, bot: false };
    room.players.push(pl); touch(room); attach(room, pl, socket); emitRoom(room);
  });
  on('rejoin', (d = {}) => {
    const room = rooms.get(String(d.code || '').toUpperCase());
    const pl = room && room.players.find(p => !p.bot && p.pid === d.pid);
    if (!pl) return socket.emit('rejoin-failed');
    if (pl.socketId && pl.socketId !== socket.id) { const old = io.sockets.sockets.get(pl.socketId); if (old) { old.data = {}; old.leave(room.code); old.emit('replaced'); } }
    attach(room, pl, socket); touch(room);
    const host = room.players.find(p => p.pid === room.hostPid);
    if (!host || host.bot || host.left) room.hostPid = pl.pid;
    emitRoom(room); schedule(room);
  });
  on('set-settings', (d = {}) => {
    const { room, pl } = ctx(); if (!isHost(room, pl) || room.state) return;
    if (LIMITS.includes(d.limit)) room.settings.limit = d.limit;
    if (TURN_TIMES.includes(d.turnTime)) room.settings.turnTime = d.turnTime;
    emitRoom(room);
  });
  on('add-bot', (d = {}) => {
    const { room, pl } = ctx(); if (!isHost(room, pl) || room.state) return;
    if (room.players.length >= MAX_PLAYERS) return err('Soba je puna.');
    const name = BOT_NAMES.find(n => !room.players.some(p => p.name === n)) || uniqueName(room, 'Bot');
    room.players.push({ pid: 'bot-' + newPid(), name, bot: true, connected: true, level: ['easy', 'medium', 'hard'].includes(d.level) ? d.level : 'medium' });
    emitRoom(room);
  });
  on('remove-player', (d = {}) => {
    const { room, pl, idx } = ctx(); if (!isHost(room, pl) || room.state) return;
    const i = Number(d.index); if (!Number.isInteger(i) || i < 0 || i >= room.players.length || i === idx) return;
    const target = room.players[i];
    if (!target.bot && target.socketId) { const sk = io.sockets.sockets.get(target.socketId); if (sk) { sk.data = {}; sk.leave(room.code); sk.emit('kicked'); } }
    room.players.splice(i, 1); emitRoom(room);
  });
  on('start-game', () => {
    const { room, pl } = ctx(); if (!isHost(room, pl) || room.state) return;
    if (room.players.length < 2) return err('Potrebna su najmanje 2 igrača (možeš dodati bota).');
    room.state = G.createGame(room.players.map(p => p.name), { limit: room.settings.limit });
    touch(room); emitRoom(room); schedule(room);
  });
  on('rematch', () => {
    const { room, pl } = ctx(); if (!isHost(room, pl) || !room.state || !room.state.gameOver) return;
    room.players = room.players.filter(p => p.bot || !p.left);
    if (room.players.length < 2) return err('Nema dovoljno igrača za novu partiju.');
    room.state = G.createGame(room.players.map(p => p.name), { limit: room.settings.limit });
    touch(room); emitRoom(room); schedule(room);
  });
  on('game-action', a => {
    const { room, idx, pl } = ctx(); if (!room || !room.state) return;
    if (!a || typeof a.type !== 'string' || !ACTIONS.has(a.type)) return err('Nepoznata akcija.');
    const r = G.applyAction(room.state, idx, a);
    if (!r.ok) return err(r.error);
    pl.misses = 0; if (pl.auto) pl.auto = false;
    room.state = r.state; touch(room); emitRoom(room); schedule(room);
  });
  on('leave-room', () => leaveRoom(socket));
  socket.on('disconnect', () => {
    const { room, idx, pl } = ctx(); if (!room) return;
    pl.connected = false; pl.socketId = null; pl.discAt = Date.now();
    if (!room.state) { emitRoom(room); return; } // lobi: sjedište se čuva (npr. dok šalješ kod u drugoj aplikaciji)
    if (pl.pid === room.hostPid) { const nh = humans(room).find(p => !p.left && p.connected); if (nh) room.hostPid = nh.pid; }
    emitRoom(room); schedule(room);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (!room.state) {
      for (let i = room.players.length - 1; i >= 0; i--) { const p = room.players[i]; if (!p.bot && !p.connected && now - (p.discAt || now) > 5 * 60e3) removeFromLobby(room, i); }
      if (!rooms.has(room.code)) continue;
    }
    const online = humans(room).some(p => p.connected);
    if ((!online && now - room.lastActive > 30 * 60e3) || now - room.lastActive > 3 * 3600e3) destroyRoom(room);
  }
}, 60e3).unref();

const PORT = process.env.PORT || 3000;
if (require.main === module) server.listen(PORT, '0.0.0.0', () => console.log(`Remi server running on ${PORT}`));
module.exports = { server, rooms };
