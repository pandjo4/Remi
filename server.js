const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const G = require('./public/game.js');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_, res) => res.json({ ok: true, game: 'remi-online' }));
const rooms = new Map();
const code = () => Math.random().toString(36).slice(2, 7).toUpperCase();
function publicState(room, socketId) {
  const s = room.state;
  if (!s) return { roomCode: room.code, players: room.players, started: false, hostId: room.hostId };
  return { roomCode: room.code, players: room.players, started: true, hostId: room.hostId,
    game: { ...s, hands: s.hands.map((h, i) => i === room.players.findIndex(p => p.id === socketId) ? h : h.map(() => ({ hidden: true }))) },
    myIndex: room.players.findIndex(p => p.id === socketId) };
}
function emitRoom(room) { room.players.forEach(p => io.to(p.id).emit('room-state', publicState(room, p.id))); }
function err(socket, message) { socket.emit('game-error', message); }
io.on('connection', socket => {
  socket.on('create-room', ({ name }) => {
    const playerName = String(name || 'Igrač').trim().slice(0, 18) || 'Igrač';
    let c; do { c = code(); } while (rooms.has(c));
    const room = { code: c, hostId: socket.id, players: [{ id: socket.id, name: playerName }], state: null };
    rooms.set(c, room); socket.join(c); socket.data.room = c; socket.emit('room-created', { code: c }); emitRoom(room);
  });
  socket.on('join-room', ({ code: raw, name }) => {
    const c = String(raw || '').trim().toUpperCase(); const room = rooms.get(c);
    if (!room) return err(socket, 'Soba ne postoji. Provjeri kod.');
    if (room.state) return err(socket, 'Partija je već počela.');
    if (room.players.length >= 4) return err(socket, 'Soba je puna (maksimalno 4 igrača).');
    const playerName = String(name || 'Igrač').trim().slice(0, 18) || 'Igrač';
    if (room.players.some(p => p.name.toLowerCase() === playerName.toLowerCase())) return err(socket, 'To ime je već zauzeto u sobi.');
    room.players.push({ id: socket.id, name: playerName }); socket.join(c); socket.data.room = c; emitRoom(room);
  });
  socket.on('start-game', () => {
    const room = rooms.get(socket.data.room); if (!room || room.hostId !== socket.id) return;
    if (room.players.length < 2) return err(socket, 'Potrebna su najmanje 2 igrača.');
    room.state = G.createGame(room.players.map(p => p.name)); emitRoom(room);
  });
  socket.on('game-action', action => {
    const room = rooms.get(socket.data.room); if (!room || !room.state) return;
    const idx = room.players.findIndex(p => p.id === socket.id);
    if (idx < 0) return;
    const result = G.applyAction(room.state, idx, action);
    if (!result.ok) return err(socket, result.error);
    room.state = result.state; emitRoom(room);
  });
  socket.on('disconnect', () => {
    const c = socket.data.room; const room = rooms.get(c); if (!room) return;
    room.players = room.players.filter(p => p.id !== socket.id);
    if (!room.players.length) rooms.delete(c);
    else { if (room.hostId === socket.id) room.hostId = room.players[0].id; emitRoom(room); }
  });
});
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`Remi server running on ${PORT}`));
