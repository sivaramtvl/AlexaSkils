const fs = require('fs');
const path = require('path');
const { isMatch } = require('./matcher');

const DATA_DIR = path.join(__dirname, '../data');
const SHORTS_DIR = path.join(DATA_DIR, 'shorts');
const APPRECIATIONS = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'appreciations.json'), 'utf8')
);
const APPRECIATION_MAP = new Map(APPRECIATIONS.map((a) => [a.id, a]));

function loadWordBank() {
  const map = new Map();
  const byLevel = new Map();
  if (!fs.existsSync(DATA_DIR)) return { map, byLevel };

  const files = fs
    .readdirSync(DATA_DIR)
    .filter((f) => /^words_level_\d+(_sample)?\.json$/.test(f))
    .sort();

  for (const file of files) {
    const entries = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
    for (const entry of entries) {
      map.set(entry.id, entry);
      const lvl = entry.level || 1;
      if (!byLevel.has(lvl)) byLevel.set(lvl, []);
      byLevel.get(lvl).push(entry);
    }
  }
  return { map, byLevel };
}

function loadShort(level = 1, shortNum = 1) {
  const padded = String(shortNum).padStart(2, '0');
  const candidates = [
    path.join(SHORTS_DIR, `l${level}_s${padded}.json`),
    path.join(SHORTS_DIR, `l${level}_s${padded}_sample.json`),
    path.join(SHORTS_DIR, 'l1_s01_sample.json')
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  }
  throw new Error(`No Short JSON found for level ${level}, short ${shortNum}`);
}

const { map: wordBank, byLevel: wordsByLevel } = loadWordBank();

function hindiSSML(devanagari) {
  return `<break time="300ms"/><lang xml:lang="hi-IN"><prosody rate="90%">${devanagari}</prosody></lang><break time="300ms"/>`;
}

function todayISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function updateStreak(persistent) {
  const today = todayISO();
  const last = persistent.last_played_date;
  if (!last) {
    persistent.streak_days = 1;
  } else if (last !== today) {
    const diffDays = Math.round((new Date(today) - new Date(last)) / 86400000);
    persistent.streak_days = diffDays === 1 ? (persistent.streak_days || 0) + 1 : 1;
  }
  persistent.last_played_date = today;
}

function pickAppreciation(persistent) {
  const recent = persistent.recent_appreciations || [];
  const pool = APPRECIATIONS.filter((a) => !recent.includes(a.id));
  const chosen = pool[Math.floor(Math.random() * pool.length)] || APPRECIATIONS[0];
  persistent.last_appreciation_id = chosen.id;
  persistent.recent_appreciations = [...recent, chosen.id].slice(-3);
  return `<lang xml:lang="hi-IN">${chosen.devanagari}</lang>`;
}

function recordMastery(persistent, wordId, hit) {
  if (!wordId) return;
  if (!persistent.word_mastery) persistent.word_mastery = {};
  const entry = persistent.word_mastery[wordId] || { hits: 0, misses: 0, last_seen: todayISO() };
  if (hit) entry.hits += 1;
  else entry.misses += 1;
  entry.last_seen = todayISO();
  persistent.word_mastery[wordId] = entry;
}

function buildBossQuizWords(level, persistent) {
  const mastery = persistent.word_mastery || {};
  const sortWeakest = (arr) =>
    [...arr].sort((a, b) => {
      const ma = mastery[a.id] || { hits: 0, misses: 0 };
      const mb = mastery[b.id] || { hits: 0, misses: 0 };
      return mb.misses - ma.misses || ma.hits - mb.hits;
    });

  const currentPool = sortWeakest(wordsByLevel.get(level) || []);
  const passed = persistent.passed_levels || [];

  if (level <= 2 || passed.length === 0) {
    return currentPool.slice(0, 10).map((w) => w.id);
  }

  const oldPool = [];
  for (const pLvl of passed) {
    oldPool.push(...(wordsByLevel.get(pLvl) || []));
  }
  const pickedCurrent = currentPool.slice(0, 7);
  const pickedOld = sortWeakest(oldPool).slice(0, 3);
  return [...pickedCurrent, ...pickedOld].map((w) => w.id);
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getCurrentPrompt(session, persistent) {
  if (session.active_mode === 'BOSS_QUIZ' || session.active_mode === 'TEST_MODE') {
    const qIdx = session.quiz_index || 0;
    const total = (session.quiz_word_ids || []).length;
    const wordId = (session.quiz_word_ids || [])[qIdx];
    const word = wordBank.get(wordId);
    return `Question ${qIdx + 1} of ${total}: How do you say ${word ? word.meaning : 'this word'} in Hindi?`;
  }
  const shortData = loadShort(session.current_level || 1, session.current_short || 1);
  const isRecall = session.active_mode === 'MAGIC_DOORS_RECALL';
  const list = isRecall ? shortData.recall_lock : shortData.scenes;
  const idx = isRecall && session.recall_order ? session.recall_order[session.scene_index || 0] : (session.scene_index || 0);
  const item = list[idx];
  return item ? item.prompt_ssml : 'Say Play Magic Doors to start!';
}

function handleLaunch(session, persistent = {}) {
  updateStreak(persistent);
  const level = persistent.current_level || 1;
  const shortNum = persistent.current_short || 1;
  session.current_level = level;
  session.current_short = shortNum;
  session.attempt_count = 0;

  const namePrefix = session.active_profile === 'admin' ? '' : ', Vinay';
  if (persistent.pending_level_quiz) {
    session.active_mode = 'MODE_SELECT';
    return {
      speech: `Shabash${namePrefix}! You finished Level ${level}! Ready for the 10-word Boss Quiz to unlock Level ${level + 1}?`,
      reprompt: 'Say Yes or Play Magic Doors to start the Boss Quiz.',
      shouldEndSession: false,
      savePersistent: true
    };
  }

  const resume = persistent.resume_state;
  if (resume && resume.in_progress) {
    const shortData = loadShort(level, shortNum);
    session.active_mode = 'MODE_SELECT';
    return {
      speech: `Welcome back${namePrefix}! You left off at ${resume.phase === 'recall' ? 'Recall Lock' : 'Scene'} ${resume.index + 1} of ${shortData.title}. Say Play Magic Doors to pick up right there!`,
      reprompt: 'Say Play Magic Doors to resume, or Exit.',
      shouldEndSession: false,
      savePersistent: true
    };
  }

  const shortData = loadShort(level, shortNum);
  session.active_mode = 'MODE_SELECT';
  return {
    speech: `Namaste${namePrefix}! You're on Level ${level}, Short ${shortNum} of 15—${shortData.title}. Say Play Magic Doors to start, or Exit.`,
    reprompt: 'Say Play Magic Doors to start, or Exit.',
    shouldEndSession: false,
    savePersistent: true
  };
}

function startMagicDoors(session, persistent = {}) {
  const level = persistent.current_level || 1;
  const shortNum = persistent.current_short || 1;
  session.current_level = level;
  session.current_short = shortNum;
  session.attempt_count = 0;

  if (persistent.pending_level_quiz) {
    const quizIds = buildBossQuizWords(level, persistent);
    session.active_mode = 'BOSS_QUIZ';
    session.quiz_word_ids = quizIds;
    session.quiz_index = 0;
    session.score = 0;
    const prompt = getCurrentPrompt(session, persistent);
    return {
      speech: `Boss Quiz time! ${prompt}`,
      reprompt: prompt,
      shouldEndSession: false
    };
  }

  const shortData = loadShort(level, shortNum);
  const resume = persistent.resume_state;
  if (resume && resume.in_progress && resume.short_id === shortData.short_id) {
    session.active_mode = resume.phase === 'recall' ? 'MAGIC_DOORS_RECALL' : 'MAGIC_DOORS_TEACH';
    session.scene_index = resume.index || 0;
    session.score = resume.score || 0;
    const prompt = getCurrentPrompt(session, persistent);
    return {
      speech: `Picking right back up! ${prompt}`,
      reprompt: prompt,
      shouldEndSession: false
    };
  }

  session.active_mode = 'MAGIC_DOORS_TEACH';
  session.scene_index = 0;
  session.score = 0;
  persistent.resume_state = {
    in_progress: true,
    short_id: shortData.short_id,
    phase: 'scene',
    index: 0,
    score: 0
  };
  const firstScene = shortData.scenes[0];
  const vinay = session.active_profile === 'admin' ? '' : ', Vinay';
  return {
    speech: `Great${vinay}! Welcome to ${shortData.title}! ${firstScene.prompt_ssml}`,
    reprompt: firstScene.prompt_ssml,
    shouldEndSession: false,
    savePersistent: true
  };
}

function startTestMode(session, persistent = {}) {
  const mastery = persistent.word_mastery || {};
  const learnedIds = Object.keys(mastery).filter((id) => wordBank.has(id));

  let quizIds;
  if (learnedIds.length > 0) {
    quizIds = learnedIds
      .sort((a, b) => {
        const ma = mastery[a];
        const mb = mastery[b];
        return mb.misses - ma.misses || ma.hits - mb.hits;
      })
      .slice(0, 10);
  } else {
    const firstShort = startMagicDoors(session, persistent);
    return {
      ...firstShort,
      speech: `Let's play your first Magic Doors Short first to learn a few words! ${firstShort.speech}`
    };
  }

  session.active_mode = 'TEST_MODE';
  session.quiz_word_ids = quizIds;
  session.quiz_index = 0;
  session.score = 0;
  session.attempt_count = 0;

  const prompt = getCurrentPrompt(session, persistent);
  return {
    speech: `Test Mode! Let's see how many words you remember. ${prompt}`,
    reprompt: prompt,
    shouldEndSession: false
  };
}

function buildRevisionBatchSpeech(session) {
  const ids = session.revision_word_ids || [];
  const idx = session.revision_index || 0;
  const batch = ids.slice(idx, idx + 5);
  const lines = batch.map((id) => {
    const w = wordBank.get(id);
    return w ? `${w.meaning}... <break time="800ms"/> ${hindiSSML(w.devanagari)}.` : '';
  }).filter(Boolean);

  const prefix = idx === 0 ? `Let's revise ${session.revision_label}! <break time="400ms"/> ` : '';
  return `${prefix}${lines.join(' <break time="500ms"/> ')} <break time="500ms"/> Say next for 5 more, repeat to hear those again, or stop!`;
}

function startRevisionMode(session, persistent = {}, levelNum = null, scope = null) {
  if (!levelNum && !scope) {
    session.active_mode = 'REVISION_SELECT_LEVEL';
    return {
      speech: 'Welcome to Revision Mode! Which level do you want to revise, 1 through 10? Or say all to review words you learned so far.',
      reprompt: 'Pick a level from 1 to 10, or say all.',
      shouldEndSession: false
    };
  }

  let wordIds = [];
  let label = 'Level 1';

  if (scope === 'all') {
    const learned = Object.keys(persistent.word_mastery || {}).filter((id) => wordBank.has(id));
    if (learned.length > 0) {
      wordIds = learned;
      label = 'all your learned words';
    } else {
      wordIds = (wordsByLevel.get(1) || []).slice(0, 10).map((w) => w.id);
      label = 'Level 1';
    }
  } else {
    const lvl = parseInt(levelNum, 10);
    if (isNaN(lvl) || lvl < 1 || lvl > 10) {
      session.active_mode = 'REVISION_SELECT_LEVEL';
      return {
        speech: 'Please pick a level from 1 to 10, or say all.',
        reprompt: 'Pick a level from 1 to 10, or say all.',
        shouldEndSession: false
      };
    }
    wordIds = (wordsByLevel.get(lvl) || []).map((w) => w.id);
    label = `Level ${lvl}`;
  }

  session.active_mode = 'REVISION_PLAYING';
  session.revision_label = label;
  session.revision_word_ids = wordIds;
  session.revision_index = 0;

  const speech = buildRevisionBatchSpeech(session);
  return {
    speech,
    reprompt: 'Say next for 5 more, repeat, or stop.',
    shouldEndSession: false
  };
}

function handleRevisionNext(session) {
  const ids = session.revision_word_ids || [];
  const nextIdx = (session.revision_index || 0) + 5;
  if (nextIdx >= ids.length) {
    session.active_mode = 'WRAP_UP';
    return {
      speech: `Shabash! You revised all ${ids.length} words of ${session.revision_label}! Say test mode to quiz yourself, Play Magic Doors, or stop.`,
      reprompt: 'Say test mode, Play Magic Doors, or stop.',
      shouldEndSession: false
    };
  }
  session.revision_index = nextIdx;
  const speech = buildRevisionBatchSpeech(session);
  return {
    speech,
    reprompt: 'Say next for 5 more, repeat, or stop.',
    shouldEndSession: false
  };
}

function requestResetProgress(session, persistent = {}, targetLevel, targetShort, targetScene = null) {
  const lvl = parseInt(targetLevel, 10);
  const sht = parseInt(targetShort, 10);
  const scn = targetScene ? parseInt(targetScene, 10) : null;
  if (isNaN(lvl) || lvl < 1 || lvl > 10 || isNaN(sht) || sht < 1 || sht > 15) {
    return {
      speech: 'Please pick a valid level from 1 to 10 and short from 1 to 15.',
      reprompt: 'Say reset progress to level 1 short 1.',
      shouldEndSession: false
    };
  }

  if (session.active_profile === 'admin') {
    persistent.current_level = lvl;
    persistent.current_short = sht;
    persistent.pending_level_quiz = false;
    const sceneIdx = scn && scn >= 1 && scn <= 10 ? scn - 1 : 0;
    persistent.resume_state = {
      in_progress: true,
      short_id: `l${lvl}_s${String(sht).padStart(2, '0')}`,
      phase: 'scene',
      index: sceneIdx,
      score: 0
    };
    session.active_mode = 'MAGIC_DOORS_TEACH';
    session.current_level = lvl;
    session.current_short = sht;
    session.scene_index = sceneIdx;
    session.attempt_count = 0;
    session.score = 0;
    const shortData = loadShort(lvl, sht);
    const prompt = shortData.scenes[sceneIdx].prompt_ssml;
    return {
      speech: `Admin jump to Level ${lvl}, Short ${sht}, Scene ${sceneIdx + 1}! ${prompt}`,
      reprompt: prompt,
      shouldEndSession: false,
      savePersistent: true
    };
  }

  const curLevel = persistent.current_level || 1;
  const curShort = persistent.current_short || 1;
  if (lvl > curLevel || (lvl === curLevel && sht >= curShort)) {
    return {
      speech: `You can only reset backwards to an earlier level or short! You're currently on Level ${curLevel}, Short ${curShort}.`,
      reprompt: 'Say Play Magic Doors to continue, or pick an earlier level and short.',
      shouldEndSession: false
    };
  }

  session.active_mode = 'CONFIRM_RESET';
  session.pending_reset = { level: lvl, short: sht };
  return {
    speech: `Are you sure you want to reset your progress back to Level ${lvl}, Short ${sht}? Say Yes to confirm, or No to cancel.`,
    reprompt: 'Say Yes to confirm, or No to cancel.',
    shouldEndSession: false
  };
}

function confirmResetProgress(session, persistent = {}) {
  const pending = session.pending_reset;
  if (!pending) return handleLaunch(session, persistent);

  persistent.current_level = pending.level;
  persistent.current_short = pending.short;
  persistent.pending_level_quiz = false;
  persistent.passed_levels = (persistent.passed_levels || []).filter((l) => l < pending.level);
  persistent.resume_state = {
    in_progress: false,
    short_id: `l${pending.level}_s${String(pending.short).padStart(2, '0')}`,
    phase: 'scene',
    index: 0
  };
  session.active_mode = 'MODE_SELECT';
  delete session.pending_reset;

  return {
    speech: `Done! Progress reset to Level ${pending.level}, Short ${pending.short}. Say Play Magic Doors to start!`,
    reprompt: 'Say Play Magic Doors to start!',
    shouldEndSession: false,
    savePersistent: true
  };
}

function handleRepeat(session, persistent = {}) {
  if (session.active_mode === 'REVISION_PLAYING') {
    const speech = buildRevisionBatchSpeech(session);
    return {
      speech,
      reprompt: 'Say next for 5 more, repeat, or stop.',
      shouldEndSession: false
    };
  }
  const prompt = getCurrentPrompt(session, persistent);
  return {
    speech: prompt,
    reprompt: prompt,
    shouldEndSession: false
  };
}

function handleExplainAppreciation(session, persistent = {}) {
  const appId = persistent.last_appreciation_id;
  const app = appId ? APPRECIATION_MAP.get(appId) : null;
  const currentPrompt = getCurrentPrompt(session, persistent);

  if (!app) {
    return {
      speech: `Let's keep going! ${currentPrompt}`,
      reprompt: currentPrompt,
      shouldEndSession: false
    };
  }

  return {
    speech: `<lang xml:lang="hi-IN">${app.devanagari}</lang> means ${app.meaning}. Now let's continue: ${currentPrompt}`,
    reprompt: currentPrompt,
    shouldEndSession: false
  };
}

function handleBossQuizAnswer(session, userSpeech, persistent) {
  const qIdx = session.quiz_index || 0;
  const quizIds = session.quiz_word_ids || [];
  const word = wordBank.get(quizIds[qIdx]);

  let prefix = '';
  if (isMatch(userSpeech, word)) {
    session.score = (session.score || 0) + 1;
    if (isRecall) session.recall_score = (session.recall_score || 0) + 1;
    recordMastery(persistent, word.id, true);
    prefix = `${pickAppreciation(persistent)} `;
  } else {
    recordMastery(persistent, word.id, false);
    prefix = `Good try! ${word.meaning} in Hindi is ${hindiSSML(word.devanagari)}, ${word.transliteration}. `;
  }

  session.quiz_index = qIdx + 1;
  if (session.quiz_index < quizIds.length) {
    const nextPrompt = getCurrentPrompt(session, persistent);
    return {
      speech: `${prefix}${nextPrompt}`,
      reprompt: nextPrompt,
      shouldEndSession: false,
      savePersistent: true
    };
  }

  // Quiz finished
  const total = quizIds.length;
  if (session.active_mode === 'TEST_MODE') {
    session.active_mode = 'WRAP_UP';
    const praise = session.score >= Math.ceil(total * 0.7) ? `${pickAppreciation(persistent)} ` : '';
    return {
      speech: `${prefix}${praise}Test complete! You scored ${session.score} out of ${total}. Say Play Test Mode to try again, Play Magic Doors for your adventure, or Goodbye!`,
      reprompt: 'Say Play Test Mode, Play Magic Doors, or Goodbye.',
      shouldEndSession: false,
      savePersistent: true
    };
  }

  const passed = session.score >= 7;
  const level = persistent.current_level || 1;
  session.active_mode = 'WRAP_UP';

  if (passed) {
    persistent.passed_levels = Array.from(new Set([...(persistent.passed_levels || []), level]));
    persistent.pending_level_quiz = false;
    persistent.current_level = Math.min(10, level + 1);
    persistent.current_short = 1;
    return {
      speech: `${prefix}Woohoo! You scored ${session.score} out of 10 and unlocked Level ${persistent.current_level}! Say Play Magic Doors to explore, or Goodbye!`,
      reprompt: 'Say Play Magic Doors or Goodbye.',
      shouldEndSession: false,
      savePersistent: true
    };
  }

  return {
    speech: `${prefix}You scored ${session.score} out of 10! You're so close—say Play Magic Doors to retry the Boss Quiz, or Goodbye for today!`,
    reprompt: 'Say Play Magic Doors to retry, or Goodbye.',
    shouldEndSession: false,
    savePersistent: true
  };
}

function handleAnswer(session, userSpeech, persistent = {}) {
  const mode = session.active_mode;
  if (mode === 'BOSS_QUIZ' || mode === 'TEST_MODE') {
    return handleBossQuizAnswer(session, userSpeech, persistent);
  }
  if (mode !== 'MAGIC_DOORS_TEACH' && mode !== 'MAGIC_DOORS_RECALL') {
    return handleLaunch(session, persistent);
  }

  const shortData = loadShort(session.current_level || 1, session.current_short || 1);
  const isRecall = mode === 'MAGIC_DOORS_RECALL';
  const list = isRecall ? shortData.recall_lock : shortData.scenes;
  const actualIdx = isRecall && session.recall_order ? session.recall_order[session.scene_index] : session.scene_index;
  const item = list[actualIdx];
  const word = wordBank.get(item.word_id) || {
    id: item.word_id,
    transliteration: item.word_id.replace(/_/g, ' '),
    devanagari: item.word_id.replace(/_/g, ' '),
    accepted_phonetics: [item.word_id.replace(/_/g, ' ')],
    hint: `Starts with ${item.word_id.slice(0, 2)}...`
  };

  let prefix = '';
  let advance = false;

  if (isMatch(userSpeech, word)) {
    session.score = (session.score || 0) + 1;
    if (isRecall) session.recall_score = (session.recall_score || 0) + 1;
    recordMastery(persistent, item.word_id, true);
    prefix = `${pickAppreciation(persistent)} ${item.success_ssml}`;
    advance = true;
  } else {
    session.attempt_count = (session.attempt_count || 0) + 1;
    if (session.attempt_count === 1) {
      const hint = isRecall
        ? item.hint_ssml || `Your parrot whispers a clue: ${word.hint} Try saying it!`
        : `Almost! Try saying ${word.transliteration} again!`;
      return { speech: hint, reprompt: hint, shouldEndSession: false };
    }
    if (session.attempt_count === 2) {
      const choice =
        (isRecall && item.choice_hint_ssml) ||
        `Your parrot whispers it again: ${hindiSSML(word.devanagari)}. Say ${word.transliteration}!`;
      return { speech: choice, reprompt: choice, shouldEndSession: false };
    }
    recordMastery(persistent, item.word_id, false);
    prefix =
      (isRecall && item.reveal_ssml) ||
      `It is ${hindiSSML(word.devanagari)}, ${word.transliteration}! Say it in your head and let's move on!`;
    advance = true;
  }

  if (advance) {
    session.scene_index += 1;
    session.attempt_count = 0;

    if (!isRecall && session.scene_index < shortData.scenes.length) {
      persistent.resume_state = {
        in_progress: true,
        short_id: shortData.short_id,
        phase: 'scene',
        index: session.scene_index,
        score: session.score
      };
      const next = shortData.scenes[session.scene_index];
      return { speech: `${prefix} ${next.prompt_ssml}`, reprompt: next.prompt_ssml, shouldEndSession: false, savePersistent: true };
    }

    if (!isRecall) {
      session.active_mode = 'MAGIC_DOORS_RECALL';
      session.scene_index = 0;
      session.recall_score = 0;
      session.recall_order = shuffleArray(shortData.recall_lock.map((_, i) => i));
      persistent.resume_state = {
        in_progress: true,
        short_id: shortData.short_id,
        phase: 'recall',
        index: 0,
        score: session.score
      };
      const firstRecall = shortData.recall_lock[session.recall_order[0]];
      return { speech: `${prefix} ${firstRecall.prompt_ssml}`, reprompt: firstRecall.prompt_ssml, shouldEndSession: false, savePersistent: true };
    }

    if (session.scene_index < shortData.recall_lock.length) {
      persistent.resume_state = {
        in_progress: true,
        short_id: shortData.short_id,
        phase: 'recall',
        index: session.scene_index,
        score: session.score
      };
      const nextRecall = shortData.recall_lock[session.recall_order ? session.recall_order[session.scene_index] : session.scene_index];
      return { speech: `${prefix} ${nextRecall.prompt_ssml}`, reprompt: nextRecall.prompt_ssml, shouldEndSession: false, savePersistent: true };
    }

    // Short complete!
    session.active_mode = 'WRAP_UP';
    persistent.resume_state = { in_progress: false, short_id: shortData.short_id, phase: 'scene', index: 0 };
    persistent.completed_shorts = Array.from(new Set([...(persistent.completed_shorts || []), shortData.short_id]));

    const curShort = persistent.current_short || 1;
    if (curShort >= 15) {
      persistent.pending_level_quiz = true;
    } else {
      persistent.current_short = curShort + 1;
    }

    const total = shortData.scenes.length + shortData.recall_lock.length;
    const recallTotal = shortData.recall_lock.length;
    const recallScore = session.recall_score || 0;
    const praise = recallScore >= 3 ? `${pickAppreciation(persistent)} ` : '';
    const vinay = session.active_profile === 'admin' ? '' : ', Vinay';
    return {
      speech: `${prefix} ${praise}You scored ${recallScore} out of ${recallTotal} on Recall Lock, and ${session.score} out of ${total} total${vinay}! Say Play Magic Doors for the next adventure, or Goodbye!`,
      reprompt: 'Say Play Magic Doors or Goodbye.',
      shouldEndSession: false,
      savePersistent: true
    };
  }
}

module.exports = {
  handleLaunch,
  startMagicDoors,
  startTestMode,
  startRevisionMode,
  handleRevisionNext,
  requestResetProgress,
  confirmResetProgress,
  handleRepeat,
  handleAnswer,
  handleExplainAppreciation,
  loadShort,
  loadWordBank,
  hindiSSML
};
