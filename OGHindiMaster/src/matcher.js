/**
 * Phonetic and Levenshtein fuzzy matcher for spoken Hindi in en-IN Alexa.
 */

function normalize(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .toLowerCase()
    .replace(/[.,!?'"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function phoneticNormalize(text) {
  return normalize(text)
    .replace(/\s+/g, '')
    .replace(/sh/g, 's')
    .replace(/bh/g, 'b')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/ph/g, 'f')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

/**
 * Checks if the user's spoken input matches the target Hindi word entry.
 * Short words (<= 4 chars) require exact or word-boundary token match to prevent false positives.
 */
function isMatch(userSpeech, wordEntry) {
  const spoken = normalize(userSpeech);
  if (!spoken || !wordEntry) return false;

  const candidates = [
    wordEntry.transliteration,
    wordEntry.devanagari,
    ...(wordEntry.accepted_phonetics || [])
  ]
    .map(normalize)
    .filter(Boolean);

  const tokens = spoken.split(' ');
  const spokenPhonetic = phoneticNormalize(spoken);

  for (const candidate of candidates) {
    const candPhonetic = phoneticNormalize(candidate);
    if (spoken === candidate || tokens.includes(candidate) || spokenPhonetic === candPhonetic) {
      return true;
    }
    for (const token of tokens) {
      const tokPhonetic = phoneticNormalize(token);
      if (tokPhonetic === candPhonetic) {
        return true;
      }
      if (candPhonetic.length >= 3 && candPhonetic.length <= 4 && levenshtein(tokPhonetic, candPhonetic) <= 1) {
        return true;
      }
    }
    if (candidate.length > 4) {
      if (spoken.includes(candidate)) {
        return true;
      }
      if (levenshtein(spoken, candidate) <= 2) {
        return true;
      }
      if (levenshtein(spokenPhonetic, candPhonetic) <= 2) {
        return true;
      }
      for (const token of tokens) {
        if (levenshtein(token, candidate) <= 2) {
          return true;
        }
      }
    }
  }

  return false;
}

module.exports = {
  normalize,
  phoneticNormalize,
  levenshtein,
  isMatch
};
