const fs = require('fs');
const path = require('path');

let CURATED_ARITH = [];
let CURATED_MONEY = [];
let CURATED_BLUFF = [];
try {
  CURATED_ARITH = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../data/curated_speed_arithmetic.json'), 'utf8')
  );
} catch {
  CURATED_ARITH = [];
}
try {
  CURATED_MONEY = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../data/curated_money_change.json'), 'utf8')
  );
} catch {
  CURATED_MONEY = [];
}
try {
  CURATED_BLUFF = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../data/curated_bluff_buster.json'), 'utf8')
  );
} catch {
  CURATED_BLUFF = [];
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function genSpeedArithmetic(level, idx) {
  if (level === 1) {
    const type = idx % 4;
    if (type === 0) {
      const a = randInt(5, 30);
      const b = randInt(4, 20);
      return {
        id: `arith_l1_${idx}_${a}_${b}`,
        mode: 'SPEED_ARITHMETIC',
        level,
        kind: 'NUMBER',
        prompt: `What is ${a} plus ${b}?`,
        answer: a + b,
        reveal: `${a} plus ${b} is ${a + b}.`
      };
    }
    if (type === 1) {
      const a = randInt(15, 50);
      const b = randInt(3, a - 2);
      return {
        id: `arith_l1_${idx}_${a}_${b}`,
        mode: 'SPEED_ARITHMETIC',
        level,
        kind: 'NUMBER',
        prompt: `What is ${a} minus ${b}?`,
        answer: a - b,
        reveal: `${a} minus ${b} is ${a - b}.`
      };
    }
    if (type === 2) {
      const t = pick([2, 3, 4, 5, 10]);
      const m = randInt(2, 10);
      return {
        id: `arith_l1_${idx}_${t}x${m}`,
        mode: 'SPEED_ARITHMETIC',
        level,
        kind: 'NUMBER',
        prompt: `What is ${t} times ${m}?`,
        answer: t * m,
        reveal: `${t} times ${m} is ${t * m}.`
      };
    }
    const n = randInt(3, 20);
    return {
      id: `arith_l1_${idx}_dbl_${n}`,
      mode: 'SPEED_ARITHMETIC',
      level,
      kind: 'NUMBER',
      prompt: `What is double ${n}?`,
      answer: n * 2,
      reveal: `Double ${n} is ${n * 2}.`
    };
  }

  if (level === 2) {
    const type = idx % 4;
    if (type === 0) {
      const a = randInt(20, 65);
      const b = randInt(12, 35);
      return {
        id: `arith_l2_${idx}_${a}_${b}`,
        mode: 'SPEED_ARITHMETIC',
        level,
        kind: 'NUMBER',
        prompt: `What is ${a} plus ${b}?`,
        answer: a + b,
        reveal: `${a} plus ${b} is ${a + b}.`
      };
    }
    if (type === 1) {
      const a = randInt(40, 100);
      const b = randInt(11, 39);
      return {
        id: `arith_l2_${idx}_${a}_${b}`,
        mode: 'SPEED_ARITHMETIC',
        level,
        kind: 'NUMBER',
        prompt: `What is ${a} minus ${b}?`,
        answer: a - b,
        reveal: `${a} minus ${b} is ${a - b}.`
      };
    }
    if (type === 2) {
      const t = pick([6, 7, 8, 9]);
      const m = randInt(2, 10);
      return {
        id: `arith_l2_${idx}_${t}x${m}`,
        mode: 'SPEED_ARITHMETIC',
        level,
        kind: 'NUMBER',
        prompt: `What is ${t} times ${m}?`,
        answer: t * m,
        reveal: `${t} times ${m} is ${t * m}.`
      };
    }
    const half = randInt(6, 50) * 2;
    return {
      id: `arith_l2_${idx}_half_${half}`,
      mode: 'SPEED_ARITHMETIC',
      level,
      kind: 'NUMBER',
      prompt: `What is half of ${half}?`,
      answer: half / 2,
      reveal: `Half of ${half} is ${half / 2}.`
    };
  }

  // Level 3
  const type = idx % 4;
  if (type === 0) {
    const a = randInt(50, 160);
    const b = randInt(25, 90);
    return {
      id: `arith_l3_${idx}_${a}_${b}`,
      mode: 'SPEED_ARITHMETIC',
      level,
      kind: 'NUMBER',
      prompt: `What is ${a} plus ${b}?`,
      answer: a + b,
      reveal: `${a} plus ${b} is ${a + b}.`
    };
  }
  if (type === 1) {
    const t = randInt(6, 12);
    const m = randInt(3, 12);
    const prod = t * m;
    return {
      id: `arith_l3_${idx}_div_${prod}_${t}`,
      mode: 'SPEED_ARITHMETIC',
      level,
      kind: 'NUMBER',
      prompt: `What is ${prod} divided by ${t}?`,
      answer: m,
      reveal: `${prod} divided by ${t} is ${m}.`
    };
  }
  if (type === 2) {
    const t = randInt(6, 12);
    const m = randInt(4, 12);
    return {
      id: `arith_l3_${idx}_${t}x${m}`,
      mode: 'SPEED_ARITHMETIC',
      level,
      kind: 'NUMBER',
      prompt: `What is ${t} times ${m}?`,
      answer: t * m,
      reveal: `${t} times ${m} is ${t * m}.`
    };
  }
  const n = randInt(25, 75);
  return {
    id: `arith_l3_${idx}_dbl_${n}`,
    mode: 'SPEED_ARITHMETIC',
    level,
    kind: 'NUMBER',
    prompt: `What is double ${n}?`,
    answer: n * 2,
    reveal: `Double ${n} is ${n * 2}.`
  };
}

function genMoneyChange(level, idx) {
  if (level === 1) {
    if (idx % 2 === 0) {
      const a = randInt(1, 4) * 10;
      const b = randInt(1, 4) * 10;
      return {
        id: `money_l1_${idx}_${a}_${b}`,
        mode: 'MONEY_CHANGE',
        level,
        kind: 'NUMBER',
        prompt: `You buy a toy for ${a} rupees and a book for ${b} rupees. How many rupees in total?`,
        answer: a + b,
        reveal: `${a} plus ${b} is ${a + b} rupees.`
      };
    }
    const paid = pick([50, 100]);
    const cost = randInt(1, (paid / 10) - 1) * 10;
    return {
      id: `money_l1_${idx}_${paid}_${cost}`,
      mode: 'MONEY_CHANGE',
      level,
      kind: 'NUMBER',
      prompt: `A snack costs ${cost} rupees and you pay ${paid} rupees. How much change do you get?`,
      answer: paid - cost,
      reveal: `${paid} minus ${cost} is ${paid - cost} rupees.`
    };
  }

  if (level === 2) {
    const paid = pick([100, 200]);
    const a = randInt(2, 8) * 5;
    const b = randInt(2, 8) * 5;
    const total = a + b;
    return {
      id: `money_l2_${idx}_${paid}_${total}`,
      mode: 'MONEY_CHANGE',
      level,
      kind: 'NUMBER',
      prompt: `You buy juice for ${a} rupees and chips for ${b} rupees, and pay ${paid} rupees. How much change do you get?`,
      answer: paid - total,
      reveal: `${a} plus ${b} is ${total}, so ${paid} minus ${total} is ${paid - total} rupees.`
    };
  }

  // Level 3
  if (idx % 2 === 0) {
    const qty = randInt(2, 4);
    const price = randInt(3, 9) * 10;
    const paid = 500;
    const total = qty * price;
    return {
      id: `money_l3_${idx}_${qty}x${price}`,
      mode: 'MONEY_CHANGE',
      level,
      kind: 'NUMBER',
      prompt: `You buy ${qty} notebooks at ${price} rupees each and pay ${paid} rupees. How much change do you get?`,
      answer: paid - total,
      reveal: `${qty} times ${price} is ${total}, so ${paid} minus ${total} is ${paid - total} rupees.`
    };
  }
  const have = randInt(6, 15) * 10;
  const need = randInt(16, 25) * 10;
  return {
    id: `money_l3_${idx}_short_${have}_${need}`,
    mode: 'MONEY_CHANGE',
    level,
    kind: 'NUMBER',
    prompt: `A game costs ${need} rupees and you have ${have} rupees. How many more rupees do you need?`,
    answer: need - have,
    reveal: `${need} minus ${have} is ${need - have} rupees.`
  };
}

function genBluffBuster(level, idx) {
  if (idx % 2 === 0) {
    // True/False trap
    const maxTable = level === 1 ? 5 : level === 2 ? 9 : 12;
    const a = randInt(2, maxTable);
    const b = randInt(2, 10);
    const isTrue = Math.random() < 0.5;
    const offset = isTrue ? 0 : pick([-2, -1, 1, 2]);
    const shown = a * b + offset;
    return {
      id: `bluff_l${level}_${idx}_${a}x${b}_${shown}`,
      mode: 'BLUFF_BUSTER',
      level,
      kind: 'TRUE_FALSE',
      prompt: `True or false: ${a} times ${b} is ${shown}?`,
      answer: isTrue,
      reveal: `${isTrue ? 'True' : 'False'}! ${a} times ${b} is ${a * b}.`
    };
  }

  // 2-choice estimation
  const a = level === 1 ? randInt(12, 38) : level === 2 ? randInt(22, 68) : randInt(42, 138);
  const b = level === 1 ? randInt(11, 28) : level === 2 ? randInt(21, 48) : randInt(31, 88);
  const sum = a + b;
  const low = Math.floor(sum / 10) * 10;
  const high = low + 10;
  const closer = sum - low < high - sum ? low : high;
  return {
    id: `bluff_est_l${level}_${idx}_${a}_${b}`,
    mode: 'BLUFF_BUSTER',
    level,
    kind: 'NUMBER',
    prompt: `Is ${a} plus ${b} closer to ${low} or ${high}?`,
    answer: closer,
    reveal: `${a} plus ${b} is ${sum}, which is closer to ${closer}.`
  };
}

function generateSprint(mode, level, masteredIds = []) {
  const curatedPool =
    mode === 'SPEED_ARITHMETIC'
      ? CURATED_ARITH
      : mode === 'MONEY_CHANGE'
      ? CURATED_MONEY
      : mode === 'BLUFF_BUSTER'
      ? CURATED_BLUFF
      : [];
  const masteredSet = new Set(Array.isArray(masteredIds) ? masteredIds : []);
  const questions = [];
  const seen = new Set();

  if (curatedPool.length > 0) {
    const unseen = curatedPool.filter((q) => q.level === level && !masteredSet.has(q.id));
    for (let i = unseen.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [unseen[i], unseen[j]] = [unseen[j], unseen[i]];
    }
    for (const q of unseen.slice(0, 10)) {
      questions.push(q);
      seen.add(q.prompt);
    }
  }

  let attempts = 0;
  while (questions.length < 10 && attempts < 100) {
    attempts += 1;
    let q;
    if (mode === 'MONEY_CHANGE') q = genMoneyChange(level, questions.length);
    else if (mode === 'BLUFF_BUSTER') q = genBluffBuster(level, questions.length);
    else q = genSpeedArithmetic(level, questions.length);

    if (!seen.has(q.prompt)) {
      seen.add(q.prompt);
      questions.push(q);
    }
  }
  return questions;
}

function nextMarathonAddend(level) {
  if (level === 1) return randInt(2, 9);
  if (level === 2) return randInt(4, 15);
  return randInt(7, 25);
}

module.exports = { generateSprint, nextMarathonAddend };
