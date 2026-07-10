const $ = id => document.getElementById(id);
const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
let state = null, room = null, isOwner = false, resultShown = false, shuffledRoomId = null;
const passButtons = [$('passTop'), $('passBottom')];
const suits = ['S', 'H', 'D', 'C'];
const rankName = rank => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[rank] || rank);
const cardUrl = card => `/cards/${card.suit}_${rankName(card.rank)}.jpg`;
const send = payload => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(payload));
const sessionKeys = ['roomId', 'playerId', 'gameState', 'rejoin'];
const mainUrl = 'https://tamtam-card-arcade.onrender.com/';
window.setTimeout(() => $('openingSplash')?.remove(), 1450);

function startTitleIntro() {
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  document.querySelectorAll('.card-fan img[data-suit]').forEach(image => {
    const rank = ranks[Math.floor(Math.random() * ranks.length)];
    image.src = `/cards/${image.dataset.suit}_${rank}.jpg`;
  });
  const hero = document.querySelector('.hero');
  window.setTimeout(() => hero?.classList.remove('intro-playing'), 1900);
}
startTitleIntro();

function runGameShuffle() {
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const cards = Array.from({ length: 6 }, (_, index) => {
    const suit = suits[index % suits.length];
    const rank = ranks[Math.floor(Math.random() * ranks.length)];
    const image = new Image(); image.src = `/cards/${suit}_${rank}.jpg`; image.alt = '';
    return image;
  });
  $('shuffleCards').replaceChildren(...cards);
  $('shuffleOverlay').hidden = false;
  window.setTimeout(() => { $('shuffleOverlay').hidden = true; }, 1650);
}

function clearSession() { sessionKeys.forEach(key => localStorage.removeItem(key)); }
function goMain() { location.href = mainUrl; }
$('goMainTop').onclick = goMain;
$('goMainGame').onclick = goMain;
function show(name) { $('home').hidden = name !== 'home'; $('lobby').hidden = name !== 'lobby'; $('game').hidden = name !== 'game'; $('endScreen').hidden = name !== 'end'; }
function setMessage(message) { $('message').textContent = message || ''; }
function playerName(id) { return state?.players.find(player => player.id === id)?.name || 'プレイヤー'; }

function renderRooms(rooms) {
  $('roomList').replaceChildren(...rooms.map(item => {
    const el = document.createElement('article'); el.className = 'room-item';
    const unavailable = item.full || item.status !== 'waiting';
    el.innerHTML = `<div><strong>${item.roomId}</strong><span>${item.currentPlayers}/${item.maxPlayers}人・${item.statusLabel}${item.full ? '（満室）' : ''}</span><small>${item.allowPassWithPlayableCards ? '自由パス' : '通常ルール'}</small></div><button data-room="${item.roomId}" ${unavailable ? 'disabled' : ''}>参加</button>`;
    return el;
  }));
  if (!rooms.length) $('roomList').textContent = '現在、募集中のルームはありません。';
}
function join(roomId) {
  const name = $('name').value.trim(); if (!name) return setMessage('名前を入力してください');
  send({ type: 'joinRoom', roomId, name });
}
$('roomList').addEventListener('click', event => { const id = event.target.dataset.room; if (id) join(id); });
$('createRoom').onclick = () => { const name = $('name').value.trim(); if (!name) return setMessage('名前を入力してください'); send({ type: 'createRoom', name, npcLevel: $('npcLevel').value, allowPassWithPlayableCards: $('freePass').checked }); };
$('joinRoom').onclick = () => join($('joinRoomId').value.trim().toUpperCase());
$('refreshRooms').onclick = () => send({ type: 'listRooms' });
$('startRoom').onclick = () => send({ type: 'startRoom' });

function renderLobby(lobby) {
  show('lobby'); $('currentRoomId').textContent = room.roomId; $('roomRule').textContent = room.allowPassWithPlayableCards ? 'パスルール：自由パス' : 'パスルール：通常ルール';
  $('players').innerHTML = lobby.map(player => `<p>${player.name}${player.connected ? '' : '（再接続待ち）'}</p>`).join('');
  $('startRoom').hidden = !isOwner; $('startRoom').disabled = !isOwner || !lobby.length;
  setMessage(isOwner ? '準備ができたらゲームを開始できます。' : 'ルーム作成者の開始を待っています。');
}
function renderGame() {
  show('game');
  const me = state.players.find(player => player.id === state.you);
  const current = state.players.find(player => player.id === state.turn);
  const playerStatusHtml = state.players.map(p => `<span class="${p.id === state.turn ? 'active' : ''} ${p.id === state.you ? 'you' : ''}"><b>${p.id === state.turn ? '▶ ' : ''}${p.name}${p.id === state.you ? '（自分）' : ''}</b><small>手札 ${p.cards}枚 ／ パス ${p.passes}${p.eliminated ? ' ／ 脱落' : ''}</small></span>`).join('');
  $('status').innerHTML = `<strong>${current ? `${current.name}の番です` : 'ゲーム終了'}</strong><div class="player-status">${playerStatusHtml}</div>`;
  $('playerStatusBottom').innerHTML = playerStatusHtml;
  $('board').replaceChildren(...suits.flatMap(suit => Array.from({ length: 13 }, (_, i) => {
    const rank = i + 1, placed = state.board[suit].includes(rank); const cell = document.createElement('div'); cell.className = 'board-cell';
    if (placed) { const img = new Image(); img.src = cardUrl({ suit, rank }); img.alt = `${suit}${rankName(rank)}`; cell.append(img); }
    return cell;
  })));
  $('hand').replaceChildren(...state.hand.map(card => { const button = document.createElement('button'); button.className = 'hand-card'; button.disabled = state.turn !== state.you || me?.eliminated; const img = new Image(); img.src = cardUrl(card); img.alt = `${card.suit}${rankName(card.rank)}`; button.append(img); button.onclick = () => send({ type: 'play', card }); return button; }));
  const canPass = Boolean(state.canPass && state.turn === state.you && !me?.eliminated);
  passButtons.forEach(button => { button.disabled = !canPass; button.title = canPass ? 'パスする' : '現在はパスできません'; });
  if (state.winner && !resultShown) showResult();
}
function showResult() {
  resultShown = true; const me = state.players.find(player => player.id === state.you); const winner = playerName(state.winner);
  const rankings = state.rankings?.length ? state.rankings : [state.winner];
  const myRank = rankings.indexOf(state.you) + 1;
  $('winnerText').textContent = `${winner}さんが勝ちました！`;
  $('yourResult').textContent = myRank ? `あなたは${myRank}位です${me?.eliminated ? '（脱落）' : ''}` : 'ゲーム終了です';
  $('resultRankings').innerHTML = rankings.map((id, index) => {
    const player = state.players.find(item => item.id === id); const isYou = id === state.you;
    return `<li class="${isYou ? 'you' : ''}"><span class="rank-number">${index + 1}位</span><strong>${player?.name || 'プレイヤー'}${isYou ? '（あなた）' : ''}</strong>${player?.eliminated ? '<small>脱落</small>' : ''}</li>`;
  }).join('');
  $('resultModal').hidden = false;
}
passButtons.forEach(button => button.onclick = () => send({ type: 'pass' }));

function requestReset() { if (confirm('このルームをリセットしてよいですか？')) send({ type: 'resetGame' }); }
$('reset').onclick = requestReset; $('lobbyReset').onclick = requestReset;
function returnHome() { clearSession(); state = room = null; resultShown = false; $('resultModal').hidden = true; show('home'); send({ type: 'listRooms' }); }
$('resultLobby').onclick = () => send({ type: 'resetGame' });
$('resultExit').onclick = () => { clearSession(); $('resultModal').hidden = true; show('end'); };
ws.onopen = () => {
  const savedRoom = localStorage.getItem('roomId'), savedPlayer = localStorage.getItem('playerId');
  if (savedRoom && savedPlayer) send({ type: 'rejoin', roomId: savedRoom, playerId: savedPlayer }); else send({ type: 'listRooms' });
};
ws.onmessage = event => {
  const data = JSON.parse(event.data);
  if (data.type === 'session') { localStorage.setItem('roomId', data.roomId); localStorage.setItem('playerId', data.playerId); localStorage.setItem('rejoin', '1'); return; }
  if (data.type === 'roomList') return renderRooms(data.rooms);
  if (data.type === 'resetComplete') { setMessage(data.message); returnHome(); return; }
  if (data.type === 'error') {
    setMessage(data.message);
    if (data.message.includes('再接続')) returnHome();
    return;
  }
  if (data.type === 'state') {
    room = data.room; state = data.state; isOwner = data.isOwner; localStorage.setItem('gameState', room.status);
    if (room.status === 'waiting') renderLobby(data.lobby); else {
      renderGame();
      if (room.status === 'playing' && shuffledRoomId !== room.roomId) { shuffledRoomId = room.roomId; runGameShuffle(); }
    }
  }
};
ws.onclose = () => setMessage('サーバーとの接続が切れました。再読み込みすると再接続します。');
