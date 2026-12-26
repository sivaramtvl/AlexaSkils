const test = require('node:test');
const assert = require('node:assert/strict');
const { matchList } = require('../src/matcher');
const { handleLaunch, startGame, handleAnswer } = require('../src/engine');

test('short country/capital names do not false-match (Iran vs Iraq, Mali vs Male)', () => {
  assert.equal(matchList('Iran', ['Iraq']), false);
  assert.equal(matchList('Iraq', ['Iran']), false);
  assert.equal(matchList('Mali', ['Malé']), false);
  assert.equal(matchList('Iran', ['Iran']), true);
});

test('NFD accent stripping matches Brasilia and Chisinau', () => {
  assert.equal(matchList('Brasilia', ['Brasília']), true);
  assert.equal(matchList('Chisinau', ['Chișinău']), true);
});

test('Bluff Buster reveals immediately on wrong answer without Attempt 1 clue', () => {
  const session = {};
  const persistent = {};
  handleLaunch(session, persistent);
  startGame(session, persistent, 'BLUFF_BUSTER');
  session.bluff_is_true = false;

  const res = handleAnswer(session, 'true', persistent);
  assert.match(res.speech, /It's /);
  assert.equal(session.q_index, 1);
});
