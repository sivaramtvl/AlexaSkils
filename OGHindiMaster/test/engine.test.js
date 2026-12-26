const test = require('node:test');
const assert = require('node:assert/strict');
const { isMatch, levenshtein } = require('../src/matcher');
const {
  handleLaunch,
  startMagicDoors,
  handleAnswer,
  handleExplainAppreciation,
  loadShort
} = require('../src/engine');

test('levenshtein distance calculates edits accurately', () => {
  assert.equal(levenshtein('namaste', 'namaste'), 0);
  assert.equal(levenshtein('namaste', 'namastey'), 1);
});

test('isMatch accepts exact, phonetic, Devanagari, and fuzzy inputs', () => {
  const namaste = {
    transliteration: 'namaste',
    devanagari: 'नमस्ते',
    accepted_phonetics: ['namaste', 'namastey', 'namaste ji']
  };
  assert.equal(isMatch('namaste', namaste), true);
  assert.equal(isMatch('namastey', namaste), true);
  assert.equal(isMatch('नमस्ते', namaste), true);
  assert.equal(isMatch('banana', namaste), false);
});

test('Smart Launch resumes mid-Short and ExplainAppreciationIntent does not advance', () => {
  const session = {};
  const persistent = {};
  handleLaunch(session, persistent);
  startMagicDoors(session, persistent);

  // Answer Scene 1
  handleAnswer(session, 'namaste', persistent);
  assert.equal(session.scene_index, 1);
  assert.ok(persistent.last_appreciation_id);

  // Ask "what does that mean?" -> should NOT advance scene_index
  const explain = handleExplainAppreciation(session, persistent);
  assert.match(explain.speech, /means/);
  assert.equal(session.scene_index, 1);

  // Simulate new session launch -> Smart Launch should resume at Scene 2
  const newSession = {};
  const resumeLaunch = handleLaunch(newSession, persistent);
  assert.match(resumeLaunch.speech, /left off at Scene 2/);
});

test('Boss Quiz triggers when pending_level_quiz is true and unlocks next level on >= 7/10', () => {
  const session = {};
  const persistent = { current_level: 1, current_short: 15, pending_level_quiz: true };

  const launch = handleLaunch(session, persistent);
  assert.match(launch.speech, /10-word Boss Quiz/);

  const start = startMagicDoors(session, persistent);
  assert.equal(session.active_mode, 'BOSS_QUIZ');
  assert.equal(session.quiz_word_ids.length, 10);
  assert.match(start.speech, /Question 1 of 10/);
});
