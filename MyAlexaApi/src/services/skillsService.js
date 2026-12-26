const { GetCommand, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const { docClient } = require('../db');

async function getSkillItem(tableName, alexaUserId, db = docClient) {
  if (alexaUserId) {
    const res = await db.send(
      new GetCommand({
        TableName: tableName,
        Key: { id: alexaUserId }
      })
    );
    if (res.Item) {
      return res.Item.attributes || res.Item;
    }
  }

  // Fallback for single-household personal setup: Alexa issues a different
  // amzn1.ask.account... userId per skill, so pick the richest record in the table.
  const scanRes = await db.send(new ScanCommand({ TableName: tableName }));
  const items = scanRes.Items || [];
  let best = {};
  let bestCount = 0;
  for (const raw of items) {
    const attrs = raw.attributes || raw;
    const count = Object.keys(attrs || {}).length;
    if (count > bestCount) {
      best = attrs;
      bestCount = count;
    }
  }
  return best;
}

const HINDI_WORDS = require('../data/hindi_words.json');

async function getHindiSummary(alexaUserId, db = docClient) {
  const item = await getSkillItem('OGHindiMasterProgress', alexaUserId, db);
  const mastery = item.word_mastery || {};
  const masteredWords = Object.values(mastery).filter((m) => (m.hits || 0) >= 2 && (m.hits || 0) > (m.misses || 0)).length;
  const learnedWords = Object.keys(mastery).length;
  const completedShortIds = Array.isArray(item.completed_shorts) ? item.completed_shorts : [];
  const reviewWords = Object.entries(mastery)
    .filter(([, m]) => (m.misses || 0) > 0)
    .map(([id, m]) => {
      const meta = HINDI_WORDS[id] || { meaning: id, devanagari: '', transliteration: id, level: 1 };
      return {
        id,
        meaning: meta.meaning,
        devanagari: meta.devanagari,
        transliteration: meta.transliteration,
        level: meta.level,
        misses: m.misses || 0,
        hits: m.hits || 0
      };
    })
    .sort((a, b) => b.misses - a.misses || a.hits - b.hits)
    .slice(0, 20);
  const struggling = Object.values(mastery).filter((m) => (m.misses || 0) > 0).length;
  return {
    current_level: item.current_level || 1,
    current_short: item.current_short || 1,
    streak_days: item.streak_days || 0,
    mastered_words: masteredWords,
    learned_words: learnedWords,
    completed_shorts: completedShortIds.length,
    completed_short_ids: completedShortIds,
    passed_levels: Array.isArray(item.passed_levels) ? item.passed_levels : [],
    review_words: reviewWords,
    struggling,
    pending_level_quiz: !!item.pending_level_quiz
  };
}

const GEO_COUNTRIES = require('../data/geo_countries.json');

async function getGeoSummary(alexaUserId, db = docClient) {
  const item = await getSkillItem('OGGeoMasterProgress', alexaUserId, db);
  const mastery = item.country_mastery || {};
  const continents = {
    Asia: { stamped: 0, total: 0 },
    Europe: { stamped: 0, total: 0 },
    Africa: { stamped: 0, total: 0 },
    'North America': { stamped: 0, total: 0 },
    'South America': { stamped: 0, total: 0 },
    Oceania: { stamped: 0, total: 0 }
  };
  let stampedCount = 0;
  const reviewList = [];

  for (const c of GEO_COUNTRIES) {
    if (!continents[c.continent]) continents[c.continent] = { stamped: 0, total: 0 };
    continents[c.continent].total += 1;
    const m = mastery[c.id] || { hits: 0, misses: 0 };
    if ((m.hits || 0) > 0) {
      stampedCount += 1;
      continents[c.continent].stamped += 1;
    }
    if ((m.misses || 0) > 0 && (m.hits || 0) <= (m.misses || 0)) {
      reviewList.push({
        country: c.country,
        capital: c.capital,
        continent: c.continent,
        misses: m.misses,
        hits: m.hits || 0
      });
    }
  }

  reviewList.sort((a, b) => b.misses - a.misses || a.hits - b.hits || a.country.localeCompare(b.country));

  return {
    stamped_count: stampedCount,
    total_countries: GEO_COUNTRIES.length,
    best_streak: item.best_streak || 0,
    rapid_fire_best: item.rapid_fire_best || 0,
    missed_count: reviewList.length,
    continents,
    review_list: reviewList.slice(0, 20)
  };
}

async function getMathsSummary(alexaUserId, db = docClient) {
  const item = await getSkillItem('OGMathsMasterProgress', alexaUserId, db);
  const masteredIds = Array.isArray(item.mastered_ids) ? item.mastered_ids : [];
  return {
    current_level: item.current_level || 1,
    xp: item.xp || 0,
    rank: item.rank || 'Rookie',
    streak_days: item.streak_days || 0,
    best_streak: item.best_streak || 0,
    total_sprints: item.total_sprints || 0,
    badges: item.badges || [],
    mode_stats: item.mode_stats || {},
    last_mode_scores: item.last_mode_scores || {},
    mastered_counts: {
      SPEED_ARITHMETIC: masteredIds.filter((id) => String(id).startsWith('arith_')).length,
      MONEY_CHANGE: masteredIds.filter((id) => String(id).startsWith('money_')).length,
      BLUFF_BUSTER: masteredIds.filter((id) => String(id).startsWith('bluff_')).length,
      total: masteredIds.length,
      bank_total: 900,
      per_mode_total: 300,
      mode_totals: {
        SPEED_ARITHMETIC: 300,
        MONEY_CHANGE: 300,
        BLUFF_BUSTER: 300
      }
    },
    marathon_best: item.best_marathon || item.marathon?.best_total || 0
  };
}

module.exports = { getHindiSummary, getGeoSummary, getMathsSummary };
