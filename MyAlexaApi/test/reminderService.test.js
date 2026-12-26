const test = require('node:test');
const assert = require('node:assert/strict');
const {
  advanceDateIst,
  buildDefaultStages,
  createReminder,
  updateReminder,
  markReminderDone
} = require('../src/services/reminderService');

function makeFakeDb() {
  const store = new Map();
  return {
    send: async (cmd) => {
      const name = cmd.constructor.name;
      if (name === 'PutCommand') {
        const key = `${cmd.input.Item.householdId}|${cmd.input.Item.sk}`;
        store.set(key, cmd.input.Item);
        return {};
      }
      if (name === 'GetCommand') {
        const key = `${cmd.input.Key.householdId}|${cmd.input.Key.sk}`;
        return { Item: store.get(key) };
      }
      if (name === 'DeleteCommand') {
        const key = `${cmd.input.Key.householdId}|${cmd.input.Key.sk}`;
        store.delete(key);
        return {};
      }
      return { Items: Array.from(store.values()) };
    }
  };
}

test('monthly rollover clamps Jan 31 to Feb 28 (non-leap) and restores Mar 31', () => {
  const feb = advanceDateIst('2027-01-31T10:00:00+05:30', 'MONTHLY', 31);
  assert.equal(feb, '2027-02-28T10:00:00+05:30');
  const mar = advanceDateIst(feb, 'MONTHLY', 31);
  assert.equal(mar, '2027-03-31T10:00:00+05:30');
});

test('monthly rollover clamps Jan 31 to Feb 29 in leap year 2028', () => {
  const feb = advanceDateIst('2028-01-31T10:00:00+05:30', 'MONTHLY', 31);
  assert.equal(feb, '2028-02-29T10:00:00+05:30');
  const mar = advanceDateIst(feb, 'MONTHLY', 31);
  assert.equal(mar, '2028-03-31T10:00:00+05:30');
});

test('past stages are skipped cleanly', () => {
  const nowMs = Date.parse('2027-01-10T10:00:00+05:30');
  const stages = buildDefaultStages({
    category: 'DEADLINE',
    targetIso: '2027-01-10T10:15:00+05:30',
    title: 'Flight check-in',
    nowMs
  });
  assert.equal(stages[0].key, 'minus_30m');
  assert.equal(stages[0].enabled, false);
  assert.equal(stages[0].skipped, true);
  assert.equal(stages[1].key, 'minus_5m');
  assert.equal(stages[1].enabled, true);
  assert.equal(stages[1].skipped, false);
});

test('updateReminder preserves existing alexa_alert_token on untouched stage keys', async () => {
  const db = makeFakeDb();
  const nowMs = Date.parse('2027-01-01T08:00:00+05:30');
  const created = await createReminder('home', {
    category: 'BILL',
    title: 'EB Bill',
    target_datetime_ist: '2027-01-15T10:00:00+05:30',
    repeat: 'MONTHLY',
    echo_callout: true
  }, 'ui', db, nowMs);
  created.stages[1].alexa_alert_token = 'tok_due_123';
  const updated = await updateReminder('home', created.id, { notes: 'Consumer #1234' }, db, nowMs);
  assert.equal(updated.stages[1].alexa_alert_token, 'tok_due_123');
});

test('markReminderDone rolls recurring BILL forward and closes NONE errand', async () => {
  const db = makeFakeDb();
  const nowMs = Date.parse('2027-01-31T10:05:00+05:30');
  const bill = await createReminder('home', {
    category: 'BILL',
    title: 'Internet Bill',
    target_datetime_ist: '2027-01-31T10:00:00+05:30',
    repeat: 'MONTHLY'
  }, 'ui', db, Date.parse('2027-01-20T08:00:00+05:30'));
  const rolled = await markReminderDone('home', bill.id, db, nowMs);
  assert.equal(rolled.status, 'ACTIVE');
  assert.equal(rolled.target_datetime_ist, '2027-02-28T10:00:00+05:30');
  assert.equal(rolled.anchor_day, 31);

  const errand = await createReminder('home', {
    category: 'ERRAND',
    title: 'Pick up parcel',
    target_datetime_ist: '2027-02-01T17:00:00+05:30',
    repeat: 'NONE'
  }, 'ui', db, nowMs);
  const done = await markReminderDone('home', errand.id, db, nowMs);
  assert.equal(done.status, 'DONE');
  assert.equal(done.stages.every((s) => s.enabled === false), true);
});

test('EVEN_MONTHS, ODD_MONTHS, and CUSTOM_MONTHS rollover cleanly across year boundary', () => {
  // EB bill even months: Dec -> Feb next year
  assert.equal(advanceDateIst('2026-12-15T10:00:00+05:30', 'EVEN_MONTHS', 15), '2027-02-15T10:00:00+05:30');
  // Odd months with anchor 31: Jan 31 -> Mar 31
  assert.equal(advanceDateIst('2027-01-31T10:00:00+05:30', 'ODD_MONTHS', 31), '2027-03-31T10:00:00+05:30');
  // Custom months [1, 11] (Jan & Nov): Nov -> Jan next year
  assert.equal(advanceDateIst('2026-11-10T10:00:00+05:30', 'CUSTOM_MONTHS', 10, [1, 11]), '2027-01-10T10:00:00+05:30');
  // School fees 3x/year [1, 6, 10]: Jun -> Oct -> Jan next year
  assert.equal(advanceDateIst('2027-06-05T09:00:00+05:30', 'CUSTOM_MONTHS', 5, [1, 6, 10]), '2027-10-05T09:00:00+05:30');
  assert.equal(advanceDateIst('2027-10-05T09:00:00+05:30', 'CUSTOM_MONTHS', 5, [1, 6, 10]), '2028-01-05T09:00:00+05:30');
});
