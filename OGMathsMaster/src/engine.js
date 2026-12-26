const { generateSprint, nextMarathonAddend } = require('./generators');
const {
  initState,
  updateStreakOnSprintComplete,
  computeRank,
  evaluateBadges
} = require('./progress');

const MODE_LABELS = {
  SPEED_ARITHMETIC: 'Speed Math',
  MONEY_CHANGE: 'Money Mode',
  BLUFF_BUSTER: 'Bluff Buster'
};

const MATH_PRAISES = [
  'Boom!',
  'Nailed it!',
  'Spot on!',
  'Lightning fast!',
  'Sharp!',
  'Bullseye!',
  'Crushed it!',
  'Super sharp!',
  'Brilliant, Vinay!',
  'Awesome, Vinay!',
  'Way to go, Vinay!',
  'Too easy!',
  'On fire, Vinay!',
  'Bingo!',
  'Genius!'
];

function pickPraise(session) {
  const recent = session.recent_praises || [];
  const pool = MATH_PRAISES.filter((p) => !recent.includes(p));
  const chosen = pool[Math.floor(Math.random() * pool.length)] || MATH_PRAISES[0];
  session.recent_praises = [...recent, chosen].slice(-4);
  return chosen;
}

function thinkingReprompt(promptText) {
  return `<break time="8s"/> Take your time, Champ! ${promptText}`;
}

function handleLaunch(session, persistent = {}) {
  const state = initState(persistent);
  Object.assign(persistent, state);
  session.active_mode = 'MODE_SELECT';
  session.attempt_count = 0;

  const lastMode = state.last_mode || 'SPEED_ARITHMETIC';
  const lastScore = state.last_mode_scores ? state.last_mode_scores[lastMode] : null;
  const lastText =
    lastScore !== null && lastScore !== undefined
      ? ` Last time you got ${lastScore} out of 10 in ${MODE_LABELS[lastMode]}.`
      : '';

  const streakText = state.streak_days > 0 ? ` with a ${state.streak_days}-day streak` : '';
  return {
    speech: `Welcome back, Vinay! You're a ${state.rank}${streakText}.${lastText} Ready for a Sprint—say Speed Math, Money, or Bluff Buster!`,
    reprompt: 'Say Speed Math, Money, or Bluff Buster.',
    shouldEndSession: false
  };
}

function setLevel(session, persistent = {}, levelInput) {
  const lvl = parseInt(levelInput, 10);
  if (isNaN(lvl) || lvl < 1 || lvl > 4) {
    return {
      speech: 'Pick Level 1, 2, 3, or 4, Champ!',
      reprompt: 'Say Level 1, Level 2, Level 3, or Level 4.',
      shouldEndSession: false
    };
  }
  const state = initState(persistent);
  state.current_level = lvl;
  state.consecutive_high_scores = 0;
  Object.assign(persistent, state);
  return {
    speech: `Switched to Level ${lvl}! Say Speed Math, Money, or Bluff Buster to start a Sprint!`,
    reprompt: 'Say Speed Math, Money, or Bluff Buster.',
    shouldEndSession: false,
    savePersistent: true
  };
}

function startSprint(session, persistent = {}, mode = 'SPEED_ARITHMETIC') {
  const state = initState(persistent);
  Object.assign(persistent, state);

  const questions = generateSprint(mode, state.current_level, state.mastered_ids);
  session.active_mode = mode;
  session.questions = questions;
  session.q_index = 0;
  session.score = 0;
  session.first_try_hits = 0;
  session.run_streak = 0;
  session.attempt_count = 0;

  const first = questions[0];
  return {
    speech: `${MODE_LABELS[mode]}, Level ${state.current_level}! Question 1 of 10: ${first.prompt}`,
    reprompt: thinkingReprompt(first.prompt),
    shouldEndSession: false
  };
}

function startMarathon(session, persistent = {}) {
  const state = initState(persistent);
  Object.assign(persistent, state);

  const startVal = Math.floor(Math.random() * 10) + 5;
  const addend = nextMarathonAddend(state.current_level);
  session.active_mode = 'ADDITION_MARATHON';
  session.marathon_total = startVal;
  session.marathon_addend = addend;
  session.marathon_streak = 0;

  return {
    speech: `Addition Marathon, Level ${state.current_level}! Start at ${startVal}. Plus ${addend}?`,
    reprompt: thinkingReprompt(`${startVal} plus ${addend}?`),
    shouldEndSession: false
  };
}

function getCurrentPrompt(session) {
  if (session.active_mode === 'ADDITION_MARATHON') {
    return `${session.marathon_total} plus ${session.marathon_addend}?`;
  }
  const q = (session.questions || [])[session.q_index || 0];
  return q ? `Question ${(session.q_index || 0) + 1} of 10: ${q.prompt}` : 'Say Speed Math, Money, or Bluff Buster!';
}

function handleRepeat(session) {
  const prompt = getCurrentPrompt(session);
  return { speech: prompt, reprompt: thinkingReprompt(prompt), shouldEndSession: false };
}

function handleWait(session) {
  const prompt = getCurrentPrompt(session);
  return {
    speech: `Take your time, Champ! <break time="10s"/> Ready? ${prompt}`,
    reprompt: thinkingReprompt(prompt),
    shouldEndSession: false
  };
}

function handleAnswer(session, userInput, persistent = {}, dateOverride = null) {
  const mode = session.active_mode;
  if (mode === 'ADDITION_MARATHON') {
    const state = initState(persistent);
    const num = parseInt(userInput, 10);
    const expected = session.marathon_total + session.marathon_addend;
    if (!isNaN(num) && num === expected) {
      session.marathon_total = expected;
      session.marathon_streak += 1;
      session.marathon_addend = nextMarathonAddend(state.current_level);
      return {
        speech: `Plus ${session.marathon_addend}?`,
        reprompt: thinkingReprompt(`${session.marathon_total} plus ${session.marathon_addend}?`),
        shouldEndSession: false
      };
    }
    const streak = session.marathon_streak || 0;
    const xpGained = streak * 5;
    state.xp += xpGained;
    state.rank = computeRank(state.xp, state.rank);
    if (streak > (persistent.best_marathon || 0)) {
      persistent.best_marathon = streak;
    }
    Object.assign(persistent, state);
    session.active_mode = 'WRAP_UP';
    return {
      speech: `It was ${expected}! You got ${streak} in a row and earned ${xpGained} XP! Say Marathon to try again, Speed Math, Money, or stop!`,
      reprompt: 'Say Marathon, Speed Math, Money, or stop.',
      shouldEndSession: false,
      savePersistent: true
    };
  }
  if (!['SPEED_ARITHMETIC', 'MONEY_CHANGE', 'BLUFF_BUSTER'].includes(mode)) {
    return handleLaunch(session, persistent);
  }

  const state = initState(persistent);
  const q = session.questions[session.q_index];

  let isCorrect = false;
  if (q.kind === 'TRUE_FALSE') {
    if (typeof userInput === 'boolean') {
      isCorrect = userInput === q.answer;
    } else {
      const saidTrue = /\b(true|truth|through|yes|yeah|yep|right|correct)\b/i.test(String(userInput));
      const saidFalse = /\b(false|falls|fault|faults|no|nope|wrong|incorrect|bluff|lie)\b/i.test(String(userInput));
      isCorrect = (q.answer === true && saidTrue) || (q.answer === false && saidFalse);
    }
  } else {
    const num = parseInt(userInput, 10);
    isCorrect = !isNaN(num) && num === q.answer;
  }

  let prefix = '';
  if (isCorrect) {
    session.score += 1;
    session.run_streak = (session.run_streak || 0) + 1;
    if (session.attempt_count === 0) session.first_try_hits += 1;
    state.total_correct += 1;
    state.mode_stats[mode].correct += 1;
    if (q.id && /^(arith|money|bluff)_l\d+_\d+$/.test(q.id) && !state.mastered_ids.includes(q.id)) {
      state.mastered_ids.push(q.id);
    }
    const streakMsg = session.run_streak > 0 && session.run_streak % 3 === 0 ? ` ${session.run_streak} in a row!` : '';
    prefix = `${pickPraise(session)}${streakMsg} `;
  } else if (mode !== 'BLUFF_BUSTER' && session.attempt_count === 0) {
    // Attempt 1 miss in Speed/Money: repeat cleanly without shortcut hints
    session.attempt_count = 1;
    const retry = `Almost, Champ! Try again: ${q.prompt}`;
    return { speech: retry, reprompt: thinkingReprompt(q.prompt), shouldEndSession: false };
  } else {
    // Bluff Buster immediate reveal OR Attempt 2 reveal
    session.run_streak = 0;
    prefix = `${q.reveal} `;
  }

  state.total_answered += 1;
  state.mode_stats[mode].answered += 1;
  session.q_index += 1;
  session.attempt_count = 0;

  if (session.q_index < session.questions.length) {
    Object.assign(persistent, state);
    const nextQ = session.questions[session.q_index];
    const nextPrompt = `Question ${session.q_index + 1} of 10: ${nextQ.prompt}`;
    return {
      speech: `${prefix}${nextPrompt}`,
      reprompt: thinkingReprompt(nextQ.prompt),
      shouldEndSession: false,
      savePersistent: true
    };
  }

  // Sprint Complete!
  session.active_mode = 'WRAP_UP';
  state.total_sprints += 1;
  state.last_mode = mode;
  state.last_mode_scores[mode] = session.score;

  let xpGained = session.first_try_hits * 10;
  if (session.score === 10) xpGained += 25;

  const isFirstToday = updateStreakOnSprintComplete(state, dateOverride);
  if (isFirstToday) xpGained += 15;
  state.xp += xpGained;

  const prevRank = state.rank;
  state.rank = computeRank(state.xp, prevRank);
  const rankMsg = state.rank !== prevRank ? ` Rank up to ${state.rank}!` : '';

  let levelMsg = '';
  if (session.score >= 8) {
    state.consecutive_high_scores += 1;
    if (state.consecutive_high_scores >= 2 && state.current_level < 4) {
      state.current_level += 1;
      state.consecutive_high_scores = 0;
      levelMsg = ` Level up to Level ${state.current_level}!`;
    }
  } else {
    state.consecutive_high_scores = 0;
  }

  const newBadges = evaluateBadges(state, session.score);
  const badgeMsg = newBadges.length > 0 ? ` New badge: ${newBadges.join(', ')}!` : '';

  const medal =
    session.score >= 9 ? 'Gold Medal!' : session.score >= 7 ? 'Silver Star!' : 'Good warm-up!';

  Object.assign(persistent, state);
  return {
    speech: `${prefix}Sprint complete! ${medal} You scored ${session.score} out of 10 and earned ${xpGained} XP.${rankMsg}${levelMsg}${badgeMsg} Say Speed Math, Money, Bluff Buster, or stop!`,
    reprompt: 'Say Speed Math, Money, Bluff Buster, or stop.',
    shouldEndSession: false,
    savePersistent: true
  };
}

module.exports = {
  handleLaunch,
  setLevel,
  startSprint,
  startMarathon,
  handleRepeat,
  handleWait,
  handleAnswer,
  getCurrentPrompt,
  thinkingReprompt
};
