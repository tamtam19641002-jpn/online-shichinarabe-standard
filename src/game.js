const SUITS = ['S', 'H', 'D', 'C'];

function createDeck() {
  return SUITS.flatMap(suit => Array.from({ length: 13 }, (_, i) => ({ suit, rank: i + 1 })));
}

function createGame(players, options = {}, random = Math.random) {
  if (typeof options === 'function') {
    random = options;
    options = {};
  }
  const deck = createDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const hands = Object.fromEntries(players.map(p => [p.id, []]));
  deck.forEach((card, i) => hands[players[i % players.length].id].push(card));
  const board = Object.fromEntries(SUITS.map(s => [s, [7]]));
  for (const [id, hand] of Object.entries(hands)) {
    hands[id] = hand.filter(c => c.rank !== 7);
    const filtered = hands[id];
    filtered.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.rank - b.rank);
  }
  return {
    players, hands, board, turn: 0,
    passes: Object.fromEntries(players.map(p => [p.id, 3])),
    finished: [], eliminated: [], winner: null,
    settings: { allowPassWithPlayableCards: Boolean(options.allowPassWithPlayableCards) }
  };
}

function legal(card, board) {
  const ranks = board[card.suit];
  return card.rank === Math.min(...ranks) - 1 || card.rank === Math.max(...ranks) + 1;
}

function assertTurn(game, playerId) {
  if (!game) throw new Error('ゲームが始まっていません');
  if (game.winner) throw new Error('ゲームは終了しました');
  if (game.players[game.turn].id !== playerId) throw new Error('あなたの番ではありません');
  if (!isPlayerActionable(game, playerId)) throw new Error('このプレイヤーは行動対象外です');
}

function isPlayerActionable(game, playerId) {
  return Boolean(game.hands[playerId]?.length) && !game.finished.includes(playerId) && !game.eliminated.includes(playerId);
}

function findNextActionablePlayer(game, fromIndex = game.turn) {
  for (let i = 1; i <= game.players.length; i++) {
    const index = (fromIndex + i) % game.players.length;
    if (isPlayerActionable(game, game.players[index].id)) return index;
  }
  return -1;
}

function finishGameIfNeeded(game) {
  const active = game.players.filter(player => isPlayerActionable(game, player.id));
  if (active.length <= 1) {
    game.winner = game.finished[0] || active[0]?.id || game.players.find(p => !game.eliminated.includes(p.id))?.id || game.players[0]?.id || null;
    return true;
  }
  return false;
}

function getRankings(game) {
  if (!game?.winner) return [];
  const ordered = [...game.finished];
  const active = game.players.filter(player => !ordered.includes(player.id) && !game.eliminated.includes(player.id));
  ordered.push(...active.map(player => player.id));
  ordered.push(...[...game.eliminated].reverse().filter(id => !ordered.includes(id)));
  ordered.push(...game.players.map(player => player.id).filter(id => !ordered.includes(id)));
  return ordered;
}

function advanceTurn(game) {
  if (finishGameIfNeeded(game)) return -1;
  const next = findNextActionablePlayer(game);
  if (next < 0) {
    finishGameIfNeeded(game);
    return -1;
  }
  game.turn = next;
  return next;
}

function eliminatePlayer(game, playerId) {
  if (!game.eliminated.includes(playerId) && !game.finished.includes(playerId)) game.eliminated.push(playerId);
  advanceTurn(game);
  return game;
}

function playCard(game, playerId, card) {
  assertTurn(game, playerId);
  const hand = game.hands[playerId];
  const index = hand.findIndex(c => c.suit === card?.suit && c.rank === Number(card?.rank));
  if (index < 0) throw new Error('そのカードは手札にありません');
  if (!legal(hand[index], game.board)) throw new Error('そのカードはまだ出せません');
  const [played] = hand.splice(index, 1);
  game.board[played.suit].push(played.rank);
  game.board[played.suit].sort((a, b) => a - b);
  if (!hand.length) {
    game.finished.push(playerId);
  }
  if (!game.winner) advanceTurn(game);
  return game;
}

function passTurn(game, playerId) {
  assertTurn(game, playerId);
  const hasPlayableCard = game.hands[playerId].some(c => legal(c, game.board));
  if (hasPlayableCard && !game.settings?.allowPassWithPlayableCards) throw new Error('通常ルールでは、出せるカードがある時はパスできません');
  if (game.passes[playerId] <= 0) return eliminatePlayer(game, playerId);
  game.passes[playerId]--;
  advanceTurn(game);
  return game;
}

function publicState(game, playerId) {
  if (!game) return null;
  return {
    players: game.players.map(p => ({ ...p, cards: game.hands[p.id].length, passes: game.passes[p.id], finished: game.finished.indexOf(p.id) + 1 || null, eliminated: game.eliminated.includes(p.id) })),
    hand: game.hands[playerId] || [], board: game.board, turn: game.players[game.turn]?.id, winner: game.winner, you: playerId,
    settings: game.settings,
    rankings: getRankings(game),
    canPass: canPlayerPass(game, playerId)
  };
}

function canPlayerPass(game, playerId) {
  if (!game || game.winner || game.players[game.turn]?.id !== playerId || !isPlayerActionable(game, playerId)) return false;
  return Boolean(game.settings?.allowPassWithPlayableCards) || !game.hands[playerId].some(card => legal(card, game.board));
}

module.exports = { SUITS, createDeck, createGame, legal, playCard, passTurn, publicState, isPlayerActionable, findNextActionablePlayer, advanceTurn, eliminatePlayer, canPlayerPass, getRankings };
