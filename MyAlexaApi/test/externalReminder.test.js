const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { upsertExternalReminder, markReminderDone } = require('../src/services/reminderService');

function makeFakeDb() {
  const store = new Map();
  return {
    store,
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

test('SHA-256 timingSafeEqual never throws on mismatched lengths', () => {
  const a = crypto.createHash('sha256').update('short').digest();
  const b = crypto.createHash('sha256').update('a_much_longer_expected_secret_key_12345').digest();
  assert.equal(crypto.timingSafeEqual(a, b), false);
  const c = crypto.createHash('sha256').update('a_much_longer_expected_secret_key_12345').digest();
  assert.equal(crypto.timingSafeEqual(b, c), true);
});

test('upsertExternalReminder rejects UTC Z timestamp and requires +05:30', async () => {
  const db = makeFakeDb();
  await assert.rejects(
    () => upsertExternalReminder('home', {
      title: 'Pay HDFC CC',
      target_datetime_ist: '2027-01-11T10:00:00Z'
    }, db),
    (err) => err.statusCode === 400 && err.message.includes('+05:30')
  );
});

test('external_ref creates -> updates ACTIVE preserving alexa_alert_token -> skips DONE', async () => {
  const db = makeFakeDb();
  const nowMs = Date.parse('2027-01-01T08:00:00+05:30');

  const first = await upsertExternalReminder('home', {
    external_ref: 'cc_hdfc_2027_01',
    source: 'gemini',
    category: 'BILL',
    title: 'Pay HDFC CC (24500)',
    target_datetime_ist: '2027-01-11T10:00:00+05:30',
    repeat: 'NONE',
    echo_callout: true
  }, db, nowMs);
  assert.equal(first.upserted, 'created');
  assert.ok(first.echo_sync_note);

  first.reminder.stages[1].alexa_alert_token = 'tok_keep_me';

  const second = await upsertExternalReminder('home', {
    external_ref: 'cc_hdfc_2027_01',
    source: 'gemini',
    category: 'BILL',
    title: 'Pay HDFC CC (25100)',
    target_datetime_ist: '2027-01-11T10:00:00+05:30'
  }, db, nowMs);
  assert.equal(second.upserted, 'updated');
  assert.equal(second.reminder.title, 'Pay HDFC CC (25100)');
  assert.equal(second.reminder.stages[1].alexa_alert_token, 'tok_keep_me');

  await markReminderDone('home', first.reminder.id, db, nowMs);

  const third = await upsertExternalReminder('home', {
    external_ref: 'cc_hdfc_2027_01',
    source: 'gemini',
    category: 'BILL',
    title: 'Pay HDFC CC (25100)',
    target_datetime_ist: '2027-01-11T10:00:00+05:30'
  }, db, nowMs);
  assert.equal(third.skipped, true);
  assert.equal(third.reason, 'already_done');
});

test('external active reminder cap enforces 429 at 50 active external items', async () => {
  const db = makeFakeDb();
  const nowMs = Date.parse('2027-01-01T08:00:00+05:30');
  for (let i = 0; i < 50; i++) {
    await upsertExternalReminder('home', {
      external_ref: `ai_item_${i}`,
      source: 'chatgpt',
      category: 'ERRAND',
      title: `Task ${i}`,
      target_datetime_ist: '2027-01-11T10:00:00+05:30'
    }, db, nowMs);
  }
  await assert.rejects(
    () => upsertExternalReminder('home', {
      external_ref: 'ai_item_overflow',
      source: 'chatgpt',
      category: 'ERRAND',
      title: 'Too many',
      target_datetime_ist: '2027-01-11T10:00:00+05:30'
    }, db, nowMs),
    (err) => err.statusCode === 429
  );
});
