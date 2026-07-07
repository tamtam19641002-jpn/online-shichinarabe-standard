const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { createGame, playCard, passTurn, publicState, legal, isPlayerActionable, advanceTurn, eliminatePlayer } = require('./src/game');

const PORT = Number(process.env.PORT || 3000);
const publicDir = path.join(__dirname, 'public');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  const requested = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const file = path.normalize(path.join(publicDir, requested));
  if (!file.startsWith(publicDir)) return res.writeHead(403).end('Forbidden');
  fs.readFile(file, (error, data) => {
    if (error) return res.writeHead(404).end('Not found');
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
const MAX_PLAYERS = 4;
const statusLabels = { waiting: '募集中', playing: '対戦中', finished: '終了' };
const send = (socket, payload) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(payload));
const roomId = () => {
  let id;
  do id = crypto.randomBytes(3).toString('hex').toUpperCase(); while (rooms.has(id));
  return id;
};
const playerId = () => crypto.randomBytes(8).toString('hex');

function roomSummary(room) {
  return { roomId: room.id, currentPlayers: room.players.size, maxPlayers: MAX_PLAYERS, status: room.status, statusLabel: statusLabels[room.status], full: room.players.size >= MAX_PLAYERS, allowPassWithPlayableCards: room.settings.allowPassWithPlayableCards };
}
function roomList() { return [...rooms.values()].map(roomSummary); }
function broadcastRoomList() { for (const socket of wss.clients) send(socket, { type: 'roomList', rooms: roomList() }); }
function lobby(room) { return [...room.players.values()].map(p => ({ id: p.id, name: p.name, connected: p.socket?.readyState === WebSocket.OPEN })); }

function broadcastRoom(room) {
  for (const player of room.players.values()) send(player.socket, {
    type: 'state', room: roomSummary(room), state: publicState(room.game, player.id), lobby: lobby(room), isOwner: player.id === room.ownerId
  });
  scheduleNpc(room);
  broadcastRoomList();
}

function chooseNpcCard(room, npc, playable) {
  if (npc.level === 'weak') return playable[Math.floor(Math.random() * playable.length)];
  if (npc.level === 'strong') return [...playable].sort((a, b) => strongScore(room.game, npc.id, b) - strongScore(room.game, npc.id, a))[0];
  return [...playable].sort((a, b) => Math.min(a.rank, 14 - a.rank) - Math.min(b.rank, 14 - b.rank))[0];
}
function strongScore(game, npcId, card) {
  const nextRank = card.rank < 7 ? card.rank - 1 : card.rank + 1;
  if (nextRank < 1 || nextRank > 13) return 4;
  if (game.hands[npcId].some(c => c.suit === card.suit && c.rank === nextRank)) return 8;
  if (Object.entries(game.hands).some(([id, hand]) => id !== npcId && hand.some(c => c.suit === card.suit && c.rank === nextRank))) return -3;
  return 0;
}

function scheduleNpc(room) {
  clearTimeout(room.npcTimer);
  room.npcTimer = null;
  if (!room.game || room.game.winner || room.status !== 'playing') return;
  const npc = room.game.players[room.game.turn];
  if (!isPlayerActionable(room.game, npc?.id)) {
    advanceTurn(room.game);
    broadcastRoom(room);
    return;
  }
  if (!npc?.npc) return;
  room.npcTimer = setTimeout(() => {
    if (room.status !== 'playing' || room.game?.players[room.game.turn]?.id !== npc.id) return;
    try {
      const playable = room.game.hands[npc.id].filter(card => legal(card, room.game.board));
      if (playable.length) playCard(room.game, npc.id, chooseNpcCard(room, npc, playable));
      else if (room.game.passes[npc.id] > 0) passTurn(room.game, npc.id);
      else eliminatePlayer(room.game, npc.id);
    } catch (error) {
      console.error('NPC recovery:', error.message);
      if (isPlayerActionable(room.game, npc.id)) eliminatePlayer(room.game, npc.id);
      else advanceTurn(room.game);
    }
    if (room.game.winner) room.status = 'finished';
    broadcastRoom(room);
  }, 650);
}

function attach(socket, room, player) {
  clearTimeout(player.disconnectTimer);
  player.disconnectTimer = null;
  socket.roomId = room.id;
  socket.playerId = player.id;
  player.socket = socket;
  send(socket, { type: 'session', roomId: room.id, playerId: player.id });
}
function fail(socket, message) { send(socket, { type: 'error', message }); }
function getContext(socket) {
  const room = rooms.get(socket.roomId);
  const player = room?.players.get(socket.playerId);
  if (!room || !player) throw new Error('ルームに参加していません');
  return { room, player };
}

wss.on('connection', socket => {
  send(socket, { type: 'roomList', rooms: roomList() });
  socket.on('message', raw => {
    try {
      const data = JSON.parse(raw);
      if (data.type === 'listRooms') return send(socket, { type: 'roomList', rooms: roomList() });
      if (data.type === 'createRoom') {
        const name = String(data.name || '').trim().slice(0, 16);
        if (!name) throw new Error('名前を入力してください');
        const id = roomId();
        const pid = playerId();
        const room = { id, players: new Map(), ownerId: pid, status: 'waiting', game: null, npcTimer: null, npcLevel: ['weak', 'normal', 'strong'].includes(data.npcLevel) ? data.npcLevel : 'normal', settings: { allowPassWithPlayableCards: Boolean(data.allowPassWithPlayableCards) } };
        const player = { id: pid, name, socket };
        room.players.set(pid, player); rooms.set(id, room); attach(socket, room, player); broadcastRoom(room); return;
      }
      if (data.type === 'joinRoom') {
        const room = rooms.get(String(data.roomId || '').trim().toUpperCase());
        const name = String(data.name || '').trim().slice(0, 16);
        if (!room) throw new Error('ルームが見つかりません');
        if (!name) throw new Error('名前を入力してください');
        if (room.status !== 'waiting') throw new Error('このルームはゲーム開始済みです');
        if (room.players.size >= MAX_PLAYERS) throw new Error('このルームは満室です');
        const pid = playerId(); const player = { id: pid, name, socket };
        room.players.set(pid, player); attach(socket, room, player); broadcastRoom(room); return;
      }
      if (data.type === 'rejoin') {
        const room = rooms.get(data.roomId); const player = room?.players.get(data.playerId);
        if (!room || !player) throw new Error('再接続できるルームがありません');
        attach(socket, room, player); broadcastRoom(room); return;
      }
      const { room, player } = getContext(socket);
      if (data.type === 'startRoom') {
        if (room.ownerId !== player.id) throw new Error('ルーム作成者だけが開始できます');
        if (room.status !== 'waiting') throw new Error('すでに開始しています');
        const participants = [...room.players.values()].map(p => ({ id: p.id, name: p.name, npc: false }));
        while (participants.length < MAX_PLAYERS) { const n = participants.length + 1; participants.push({ id: `npc-${room.id}-${n}`, name: `NPC ${n}`, npc: true, level: room.npcLevel }); }
        room.game = createGame(participants, room.settings); room.status = 'playing'; broadcastRoom(room); return;
      }
      if (data.type === 'play') playCard(room.game, player.id, data.card);
      else if (data.type === 'pass') passTurn(room.game, player.id);
      else if (data.type === 'resetGame') {
        clearTimeout(room.npcTimer); rooms.delete(room.id);
        for (const member of room.players.values()) { delete member.socket?.roomId; delete member.socket?.playerId; send(member.socket, { type: 'resetComplete', message: 'ルームをリセットしました' }); }
        broadcastRoomList(); return;
      } else throw new Error('不明な操作です');
      if (room.game.winner) room.status = 'finished';
      broadcastRoom(room);
    } catch (error) { fail(socket, error.message); }
  });
  socket.on('close', () => {
    const room = rooms.get(socket.roomId); const player = room?.players.get(socket.playerId);
    if (!room || !player || player.socket !== socket) return;
    player.socket = null;
    if (room.status === 'waiting') {
      // ブラウザ更新時はすぐ削除せず、localStorage を使った再接続を待つ。
      player.disconnectTimer = setTimeout(() => {
        if (player.socket || room.status !== 'waiting') return;
        room.players.delete(player.id);
        if (!room.players.size) rooms.delete(room.id);
        else if (room.ownerId === player.id) room.ownerId = room.players.keys().next().value;
        if (rooms.has(room.id)) broadcastRoom(room); else broadcastRoomList();
      }, 60000);
    }
    if (rooms.has(room.id)) broadcastRoom(room);
  });
});

server.listen(PORT, '0.0.0.0', () => console.log(`http://0.0.0.0:${PORT}`));
