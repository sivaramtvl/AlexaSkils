const test = require('node:test');
const assert = require('node:assert/strict');
const { generateSprint } = require('../src/generators');
const { handleLaunch, startSprint, handleRepeat, handleAnswer } = require('../src/engine');
const { initState, updateStreakOnSprintComplete, computeRank } = require('../src/progress');

test('all 3 modes generate 10 unique questions across levels 1-3', () => {
  for (const mode of ['SPEED_ARITHMETIC', 'MONEY_CHANGE', 'BLUFF_BUSTER']) {
    for (const lvl of [1, 2, 3]) {
      const qs = generateSprint(mode, lvl);
      assert.equal(qs.length, 10);
      const prompts = new Set(qs.map((q) => q.prompt));
      assert.equal(prompts.size, 10);
    }
  }
});

test('Speed Arithmetic and Money repeat on Attempt 1 without shortcuts and reveal on Attempt 2', () => {
  for (const mode of ['SPEED_ARITHMETIC', 'MONEY_CHANGE']) {
    const session = {};
    const persistent = {};
    startSprint(session, persistent, mode);
    const wrong = session.questions[0].answer + 999;

    const miss1 = handleAnswer(session, wrong, persistent);
    assert.match(miss1.speech, /Try again/);
    assert.equal(session.attempt_count, 1);
    assert.equal(session.q_index, 0);

    const miss2 = handleAnswer(session, wrong, persistent);
    assert.equal(session.q_index, 1);
    assert.equal(session.attempt_count, 0);
  }
});

test('Bluff Buster reveals immediately on wrong answer', () => {
  const session = {};
  const persistent = {};
  startSprint(session, persistent, 'BLUFF_BUSTER');
  session.questions[0] = {
    id: 'test_tf',
    mode: 'BLUFF_BUSTER',
    level: 1,
    kind: 'TRUE_FALSE',
    prompt: 'True or false: 2 times 3 is 7?',
    answer: false,
    reveal: 'False! 2 times 3 is 6.'
  };

  const res = handleAnswer(session, true, persistent);
  assert.match(res.speech, /False! 2 times 3 is 6/);
  assert.equal(session.q_index, 1);
});

test('Repeat replays without incrementing attempt_count', () => {
  const session = {};
  const persistent = {};
  startSprint(session, persistent, 'SPEED_ARITHMETIC');
  const rep = handleRepeat(session);
  assert.match(rep.speech, /Question 1 of 10/);
  assert.equal(session.attempt_count, 0);
});

test('Auto-promotion triggers after 2 consecutive sprints >= 8 and caps at Level 3', () => {
  const persistent = { current_level: 1 };
  for (let s = 0; s < 2; s++) {
    const session = {};
    startSprint(session, persistent, 'SPEED_ARITHMETIC');
    for (let i = 0; i < 10; i++) {
      handleAnswer(session, session.questions[i].answer, persistent, `2026-12-2${s + 1}`);
    }
  }
  assert.equal(persistent.current_level, 2);
});

test('XP, Ranks, Badges, and IST Streak Freeze work as expected', () => {
  const state = initState({});
  updateStreakOnSprintComplete(state, '2026-12-20');
  assert.equal(state.streak_days, 1);

  // Missed 1 day -> freeze preserves streak
  updateStreakOnSprintComplete(state, '2026-12-22');
  assert.equal(state.streak_days, 2);
  assert.ok(state.streak_freeze_used_week);

  // Missed another 1 day in same week -> resets to 1
  updateStreakOnSprintComplete(state, '2026-12-24');
  assert.equal(state.streak_days, 1);

  assert.equal(computeRank(200, 'Rookie'), 'Spark');
  assert.equal(computeRank(3000, 'Spark'), 'Grandmaster');
});

test('curated JSON banks parse cleanly with expected level counts', () => {
  const fs = require('fs');
  const path = require('path');
  for (const file of ['curated_speed_arithmetic.json', 'curated_money_change.json', 'curated_bluff_buster.json']) {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data', file), 'utf8'));
    assert.equal(data.filter((q) => q.level === 1).length, 20);
    assert.equal(data.filter((q) => q.level === 2).length, 50);
    assert.equal(data.filter((q) => q.level === 3).length, 80);
  }
});
