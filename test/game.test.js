const test = require('node:test');
const assert = require('node:assert/strict');
const { createDeck, legal, createGame, passTurn, findNextActionablePlayer, getRankings } = require('../src/game');

test('52枚のカードを作る', () => assert.equal(createDeck().length, 52));
test('7に隣接する6と8だけ出せる', () => {
  const board = { S: [7] };
  assert.equal(legal({ suit: 'S', rank: 6 }, board), true);
  assert.equal(legal({ suit: 'S', rank: 8 }, board), true);
  assert.equal(legal({ suit: 'S', rank: 5 }, board), false);
});
test('開始時に7は手札から場へ移る', () => {
  const game = createGame([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], () => 0.5);
  assert.equal(Object.values(game.hands).flat().length, 48);
  assert.deepEqual(game.board, { S: [7], H: [7], D: [7], C: [7] });
});

function stalledGame() {
  const players = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id }));
  return {
    players,
    hands: { a: [{ suit: 'S', rank: 1 }], b: [{ suit: 'H', rank: 1 }], c: [{ suit: 'D', rank: 1 }], d: [{ suit: 'C', rank: 1 }] },
    board: { S: [7], H: [7], D: [7], C: [7] },
    turn: 0,
    passes: { a: 1, b: 1, c: 1, d: 1 },
    finished: [],
    eliminated: [],
    winner: null
  };
}

test('3回目のパスでは残り0になり、次の有効な人へ進む', () => {
  const game = passTurn(stalledGame(), 'a');
  assert.deepEqual(game.eliminated, []);
  assert.equal(game.passes.a, 0);
  assert.equal(game.players[game.turn].id, 'b');
});

test('残り0でさらにパスすると4回目として脱落する', () => {
  const game = stalledGame(); game.passes.a = 0; passTurn(game, 'a');
  assert.deepEqual(game.eliminated, ['a']);
  assert.equal(game.players[game.turn].id, 'b');
});

test('手札0と脱落者を次のターン候補から除外する', () => {
  const game = stalledGame();
  game.eliminated.push('b');
  game.hands.c = [];
  assert.equal(game.players[findNextActionablePlayer(game)].id, 'd');
});

test('行動可能プレイヤーが1人になるとゲームを終了する', () => {
  const game = stalledGame();
  game.passes = { a: 0, b: 0, c: 0, d: 1 };
  passTurn(game, 'a'); passTurn(game, 'b'); passTurn(game, 'c');
  assert.equal(game.winner, 'd');
  assert.deepEqual(game.eliminated, ['a', 'b', 'c']);
  assert.deepEqual(getRankings(game), ['d', 'c', 'b', 'a']);
});

test('通常ルールは出せるカードがある時にパスできない', () => {
  const game = stalledGame(); game.hands.a = [{ suit: 'S', rank: 6 }];
  assert.throws(() => passTurn(game, 'a'), /通常ルール/);
});

test('自由パスなら出せるカードがあってもパスできる', () => {
  const game = stalledGame(); game.hands.a = [{ suit: 'S', rank: 6 }];
  game.settings = { allowPassWithPlayableCards: true };
  passTurn(game, 'a');
  assert.equal(game.passes.a, 0);
  assert.equal(game.players[game.turn].id, 'b');
});
