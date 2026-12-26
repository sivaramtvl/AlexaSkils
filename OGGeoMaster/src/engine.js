const fs = require('fs');
const path = require('path');
const { matchList } = require('./matcher');

const COUNTRIES = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../data/countries.json'), 'utf8')
);
const COUNTRY_MAP = new Map(COUNTRIES.map((c) => [c.id, c]));

const QUESTIONS_PER_FLIGHT = 10;

const GEO_PRAISES = [
  'Stamped!',
  'Touchdown, Vinay!',
  'Smooth landing!',
  'Spot on, Captain Vinay!',
  'Cleared for takeoff!',
  'Passport stamped!',
  'Sharp navigation!',
  'First class!',
  'Right on course!',
  'World class, Vinay!',
  'Magnifique! Spot on!',
  'Wunderbar! Stamped!',
  'Excelente, Captain!',
  'Sugoi! Brilliant, Vinay!',
  'Shabash, Captain Vinay!',
  'Bravo, Vinay!',
  'Fantastico! Touchdown!',
  'Perfetto! Smooth landing!'
];

function pickPraise(session) {
  const recent = session.recent_praises || [];
  const pool = GEO_PRAISES.filter((p) => !recent.includes(p));
  const chosen = pool[Math.floor(Math.random() * pool.length)] || GEO_PRAISES[0];
  session.recent_praises = [...recent, chosen].slice(-4);
  return chosen;
}

function shuffleIds(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickRapidFireIds(persistent) {
  const mastery = persistent.country_mastery || {};
  const stamped = COUNTRIES.filter((c) => (mastery[c.id]?.hits || 0) > 0).map((c) => c.id);
  if (stamped.length >= QUESTIONS_PER_FLIGHT) return shuffleIds(stamped);
  const warmup = COUNTRIES.filter((c) => c.tier === 'T1' || c.tier === 'T2').map((c) => c.id);
  return shuffleIds([...new Set([...stamped, ...warmup])]);
}

function pickFlightIds(persistent, continent = null, mode = 'QUICK_FLIGHT') {
  const mastery = persistent.country_mastery || {};
  let pool = continent
    ? COUNTRIES.filter((c) => c.continent.toLowerCase() === continent.toLowerCase())
    : [...COUNTRIES];

  if (mode === 'REVISE_MISSED') {
    pool = pool.sort((a, b) => {
      const ma = mastery[a.id] || { hits: 0, misses: 0 };
      const mb = mastery[b.id] || { hits: 0, misses: 0 };
      const aRev = ma.misses > 0 && ma.hits <= ma.misses ? 1 : 0;
      const bRev = mb.misses > 0 && mb.hits <= mb.misses ? 1 : 0;
      if (bRev !== aRev) return bRev - aRev;
      return mb.misses - ma.misses || ma.hits - mb.hits || a.country.localeCompare(b.country);
    });
  } else if (mode === 'BLUFF_BUSTER') {
    const traps = pool.filter((c) => c.decoy_city);
    const others = pool.filter((c) => !c.decoy_city);
    pool = [...traps, ...others];
  } else {
    // Retire T1 after 2 clean hits; prioritize unmastered countries
    pool = pool.sort((a, b) => {
      const ma = mastery[a.id] || { hits: 0, misses: 0 };
      const mb = mastery[b.id] || { hits: 0, misses: 0 };
      const aRetired = a.tier === 'T1' && ma.hits >= 2 ? 1 : 0;
      const bRetired = b.tier === 'T1' && mb.hits >= 2 ? 1 : 0;
      if (aRetired !== bRetired) return aRetired - bRetired;
      return ma.hits - mb.hits || mb.misses - ma.misses;
    });
  }

  return pool.slice(0, QUESTIONS_PER_FLIGHT).map((c) => c.id);
}

function buildQuestionPrompt(session) {
  const qIdx = session.q_index || 0;
  const total = (session.q_ids || []).length;
  const c = COUNTRY_MAP.get((session.q_ids || [])[qIdx]);
  if (!c) return 'Say Quick Flight to start!';

  if (session.active_mode === 'RAPID_FIRE') {
    return `What is the capital of ${c.country}?`;
  }

  const num = `Question ${qIdx + 1} of ${total}:`;
  if (session.active_mode === 'FLIP_MODE') {
    return `${num} Your plane landed in ${c.capital}. Which country are you in?`;
  }
  if (session.active_mode === 'BLUFF_BUSTER') {
    const claim = session.bluff_claim_city || c.capital;
    return `${num} True or false: ${claim} is the capital of ${c.country}?`;
  }
  return `${num} What is the capital of ${c.country}?`;
}

function prepareBluffClaim(session) {
  const c = COUNTRY_MAP.get((session.q_ids || [])[session.q_index || 0]);
  if (!c) return;
  const isTrue = !c.decoy_city && Math.random() < 0.5;
  if (isTrue) {
    session.bluff_is_true = true;
    session.bluff_claim_city = c.capital;
  } else {
    session.bluff_is_true = false;
    session.bluff_claim_city = c.decoy_city || COUNTRIES[(Math.floor(Math.random() * COUNTRIES.length))].capital;
    if (session.bluff_claim_city === c.capital) session.bluff_is_true = true;
  }
}

function handleLaunch(session, persistent = {}) {
  const mastery = persistent.country_mastery || {};
  const stamped = Object.values(mastery).filter((m) => m.hits > 0).length;
  session.active_mode = 'MODE_SELECT';
  return {
    speech: `Welcome back, Captain Vinay! You have ${stamped} of 195 passport stamps. Ready for Quick Flight, Flip Mode, Bluff Buster, Revise Missed, or Rapid Fire?`,
    reprompt: 'Say Quick Flight, Flip Mode, Bluff Buster, Revise Missed, Rapid Fire, or a continent name.',
    shouldEndSession: false
  };
}

function startGame(session, persistent = {}, mode = 'QUICK_FLIGHT', continent = null) {
  session.active_mode = mode;
  session.continent = continent;
  session.q_ids = mode === 'RAPID_FIRE' ? pickRapidFireIds(persistent) : pickFlightIds(persistent, continent, mode);
  session.q_index = 0;
  session.score = 0;
  session.attempt_count = 0;
  session.streak = 0;
  session.rapid_fire_streak = 0;

  if (mode === 'BLUFF_BUSTER') prepareBluffClaim(session);

  const label =
    mode === 'RAPID_FIRE'
      ? 'Rapid Fire'
      : mode === 'REVISE_MISSED'
      ? 'Revise Missed'
      : continent
      ? `${continent} Tour`
      : mode.replace('_', ' ');
  const prompt = buildQuestionPrompt(session);
  return {
    speech: `${label}! ${prompt}`,
    reprompt: prompt,
    shouldEndSession: false
  };
}

function handleAnswer(session, userSpeech, persistent = {}) {
  const mode = session.active_mode;
  if (!['QUICK_FLIGHT', 'FLIP_MODE', 'BLUFF_BUSTER', 'CONTINENT_CHALLENGE', 'REVISE_MISSED', 'RAPID_FIRE'].includes(mode)) {
    return handleLaunch(session, persistent);
  }

  const c = COUNTRY_MAP.get(session.q_ids[session.q_index]);
  if (!persistent.country_mastery) persistent.country_mastery = {};
  const m = persistent.country_mastery[c.id] || { hits: 0, misses: 0 };

  if (mode === 'RAPID_FIRE') {
    const correct = matchList(userSpeech, [c.capital, ...(c.capital_aliases || [])]);
    if (correct) {
      session.rapid_fire_streak = (session.rapid_fire_streak || 0) + 1;
      session.streak = (session.streak || 0) + 1;
      m.hits += 1;
      persistent.country_mastery[c.id] = m;
      persistent.best_streak = Math.max(persistent.best_streak || 0, session.streak);
      persistent.rapid_fire_best = Math.max(persistent.rapid_fire_best || 0, session.rapid_fire_streak);
      session.q_index += 1;
      if (session.q_index >= session.q_ids.length) {
        session.q_ids = pickRapidFireIds(persistent);
        session.q_index = 0;
      }
      const nextPrompt = buildQuestionPrompt(session);
      const milestone = session.rapid_fire_streak % 5 === 0 ? ` ${session.rapid_fire_streak} in a row!` : '';
      return {
        speech: `${pickPraise(session)}${milestone} ${nextPrompt}`,
        reprompt: nextPrompt,
        shouldEndSession: false,
        savePersistent: true
      };
    }
    const runStreak = session.rapid_fire_streak || 0;
    persistent.rapid_fire_best = Math.max(persistent.rapid_fire_best || 0, runStreak);
    session.streak = 0;
    m.misses += 1;
    persistent.country_mastery[c.id] = m;
    session.active_mode = 'WRAP_UP';
    const factMsg = c.fact ? ` ${c.fact}` : '';
    return {
      speech: `It's ${c.capital}!${factMsg} Rapid Fire over — you got ${runStreak} in a row. Best is ${persistent.rapid_fire_best}. Say Rapid Fire to go again, Quick Flight, Revise Missed, or Goodbye!`,
      reprompt: 'Say Rapid Fire, Quick Flight, Revise Missed, or Goodbye.',
      shouldEndSession: false,
      savePersistent: true
    };
  }

  let correct = false;
  if (mode === 'BLUFF_BUSTER') {
    const saidTrue = /\b(true|yes|yeah|yep|correct|right)\b/i.test(userSpeech);
    const saidFalse = /\b(false|no|nope|wrong)\b/i.test(userSpeech);
    correct = (session.bluff_is_true && saidTrue) || (!session.bluff_is_true && saidFalse);
  } else if (mode === 'FLIP_MODE') {
    correct = matchList(userSpeech, [c.country, ...(c.country_aliases || [])]);
  } else {
    correct = matchList(userSpeech, [c.capital, ...(c.capital_aliases || [])]);
  }

  let prefix = '';
  if (correct) {
    session.score += 1;
    session.streak += 1;
    m.hits += 1;
    persistent.country_mastery[c.id] = m;
    persistent.best_streak = Math.max(persistent.best_streak || 0, session.streak);
    const streakMsg = session.streak > 0 && session.streak % 5 === 0 ? ` ${session.streak} in a row!` : '';
    const factMsg = mode === 'BLUFF_BUSTER' && c.fact ? ` ${c.fact}` : '';
    prefix = `${pickPraise(session)}${streakMsg}${factMsg} `;
  } else if (mode !== 'BLUFF_BUSTER' && session.attempt_count === 0) {
    session.attempt_count = 1;
    const target = mode === 'FLIP_MODE' ? c.country : c.capital;
    const clue = `Clue: it's in ${c.continent} and starts with ${target.slice(0, 2)}. Try again!`;
    return { speech: clue, reprompt: clue, shouldEndSession: false };
  } else {
    session.streak = 0;
    m.misses += 1;
    persistent.country_mastery[c.id] = m;
    const answerText = mode === 'FLIP_MODE' ? `${c.country} in ${c.continent}` : c.capital;
    const factMsg = c.fact ? ` ${c.fact}` : '';
    prefix = `It's ${answerText}!${factMsg} `;
  }

  session.q_index += 1;
  session.attempt_count = 0;
  if (session.q_index < session.q_ids.length) {
    if (mode === 'BLUFF_BUSTER') prepareBluffClaim(session);
    const nextPrompt = buildQuestionPrompt(session);
    return {
      speech: `${prefix}${nextPrompt}`,
      reprompt: nextPrompt,
      shouldEndSession: false,
      savePersistent: true
    };
  }

  session.active_mode = 'WRAP_UP';
  return {
    speech: `${prefix}Flight complete! You scored ${session.score} out of ${session.q_ids.length}. Say Quick Flight, Flip Mode, Bluff Buster, or Goodbye!`,
    reprompt: 'Say Quick Flight, Flip Mode, Bluff Buster, or Goodbye.',
    shouldEndSession: false,
    savePersistent: true
  };
}

module.exports = { handleLaunch, startGame, handleAnswer, buildQuestionPrompt };
