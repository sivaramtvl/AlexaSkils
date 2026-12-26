const RANKS = [
  { xp: 0, name: 'Rookie' },
  { xp: 200, name: 'Spark' },
  { xp: 500, name: 'Solver' },
  { xp: 900, name: 'Strategist' },
  { xp: 1400, name: 'Calculator' },
  { xp: 2000, name: 'Math Wizard' },
  { xp: 3000, name: 'Grandmaster' }
];

const BADGE_LABELS = {
  first_gold: 'First Gold',
  shopkeeper: 'Shopkeeper',
  lie_detector: 'Lie Detector',
  hat_trick: 'Hat Trick',
  iron_streak_7: '7-Day Iron Streak',
  iron_streak_30: '30-Day Iron Streak',
  level_3_unlocked: 'Level 3 Unlocked'
};

function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function getISOWeek(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function initState(p = {}) {
  return {
    current_level: p.current_level || 1,
    consecutive_high_scores: p.consecutive_high_scores || 0,
    xp: p.xp || 0,
    rank: p.rank || 'Rookie',
    streak_days: p.streak_days || 0,
    last_played_date: p.last_played_date || null,
    streak_freeze_used_week: p.streak_freeze_used_week || null,
    best_streak: p.best_streak || 0,
    total_sprints: p.total_sprints || 0,
    total_correct: p.total_correct || 0,
    total_answered: p.total_answered || 0,
    last_mode: p.last_mode || 'SPEED_ARITHMETIC',
    last_mode_scores: p.last_mode_scores || {
      SPEED_ARITHMETIC: null,
      MONEY_CHANGE: null,
      BLUFF_BUSTER: null
    },
    badges: Array.isArray(p.badges) ? p.badges : [],
    mastered_ids: Array.isArray(p.mastered_ids) ? p.mastered_ids : [],
    mode_stats: p.mode_stats || {
      SPEED_ARITHMETIC: { correct: 0, answered: 0 },
      MONEY_CHANGE: { correct: 0, answered: 0 },
      BLUFF_BUSTER: { correct: 0, answered: 0 }
    }
  };
}

function updateStreakOnSprintComplete(state, dateOverride = null) {
  const today = dateOverride || todayIST();
  const last = state.last_played_date;
  let isFirstToday = false;

  if (!last) {
    state.streak_days = 1;
    isFirstToday = true;
  } else if (last !== today) {
    isFirstToday = true;
    const diffDays = Math.round((new Date(today) - new Date(last)) / 86400000);
    if (diffDays === 1) {
      state.streak_days += 1;
    } else if (diffDays === 2) {
      const currentWeek = getISOWeek(today);
      if (state.streak_freeze_used_week !== currentWeek) {
        state.streak_freeze_used_week = currentWeek;
        state.streak_days += 1;
      } else {
        state.streak_days = 1;
      }
    } else {
      state.streak_days = 1;
    }
  }

  state.last_played_date = today;
  if (state.streak_days > state.best_streak) {
    state.best_streak = state.streak_days;
  }
  return isFirstToday;
}

function computeRank(xp, currentRank) {
  let best = currentRank || 'Rookie';
  const curIdx = RANKS.findIndex((r) => r.name === best);
  for (let i = 0; i < RANKS.length; i++) {
    if (xp >= RANKS[i].xp && i >= curIdx) {
      best = RANKS[i].name;
    }
  }
  return best;
}

function evaluateBadges(state, sprintScore) {
  const unlocked = [];
  const add = (id) => {
    if (!state.badges.includes(id)) {
      state.badges.push(id);
      unlocked.push(BADGE_LABELS[id] || id);
    }
  };

  if (sprintScore === 10) add('first_gold');
  if (state.mode_stats.MONEY_CHANGE.correct >= 50) add('shopkeeper');
  if (state.mode_stats.BLUFF_BUSTER.correct >= 50) add('lie_detector');
  if (state.consecutive_high_scores >= 3) add('hat_trick');
  if (state.streak_days >= 7) add('iron_streak_7');
  if (state.streak_days >= 30) add('iron_streak_30');
  if (state.current_level >= 3) add('level_3_unlocked');

  return unlocked;
}

module.exports = {
  RANKS,
  BADGE_LABELS,
  todayIST,
  getISOWeek,
  initState,
  updateStreakOnSprintComplete,
  computeRank,
  evaluateBadges
};
