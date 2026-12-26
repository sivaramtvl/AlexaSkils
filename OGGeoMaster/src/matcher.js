function normalize(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,!?'"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[m][n];
}

function matchList(userSpeech, targets) {
  const spoken = normalize(userSpeech);
  if (!spoken) return false;
  const candidates = targets.map(normalize).filter(Boolean);
  const tokens = spoken.split(' ');
  for (const cand of candidates) {
    if (spoken === cand || tokens.includes(cand)) return true;
    if (cand.length > 4) {
      if (spoken.includes(cand) || levenshtein(spoken, cand) <= 2) return true;
    }
  }
  return false;
}

module.exports = { normalize, levenshtein, matchList };
