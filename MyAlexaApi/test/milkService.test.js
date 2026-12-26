const test = require('node:test');
const assert = require('node:assert/strict');
const { addDays, isValidDateStr } = require('../src/utils/dates');
const { putMilkDate, getMilkRange, settleMilk } = require('../src/services/milkService');

function makeMockDb() {
  const store = new Map();
  return {
    async send(cmd) {
      const name = cmd.constructor.name;
      if (name === 'GetCommand') {
        const k = `${cmd.input.Key.householdId}#${cmd.input.Key.sk}`;
        return { Item: store.get(k) };
      }
      if (name === 'PutCommand') {
        const item = cmd.input.Item;
        store.set(`${item.householdId}#${item.sk}`, item);
        return {};
      }
      if (name === 'QueryCommand') {
        const vals = cmd.input.ExpressionAttributeValues;
        const items = [];
        for (const item of store.values()) {
          if (item.householdId === vals[':hid'] && item.sk >= vals[':from'] && item.sk <= vals[':to']) {
            items.push(item);
          }
        }
        return { Items: items };
      }
      return {};
    }
  };
}

test('date helpers validate and add days cleanly', () => {
  assert.equal(isValidDateStr('2026-12-26'), true);
  assert.equal(isValidDateStr('26-12-2026'), false);
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
});

test('putMilkDate overwrites idempotently and getMilkRange summarizes totals', async () => {
  const db = makeMockDb();
  await putMilkDate('home', '2026-12-01', 1, 'alexa', db);
  await putMilkDate('home', '2026-12-01', 2, 'ui', db);
  await putMilkDate('home', '2026-12-02', 0, 'ui', db);

  const res = await getMilkRange('home', '2026-12-01', '2026-12-02', db);
  assert.equal(res.entries.length, 2);
  assert.equal(res.summary.total_packets, 2);
  assert.equal(res.summary.skipped_days, 1);
  assert.equal(res.summary.total_amount, 60);

  const settled = await settleMilk('home', '2026-12-02', db);
  assert.equal(settled.amount, 60);
});
