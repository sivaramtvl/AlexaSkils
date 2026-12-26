const { GetCommand, PutCommand, DeleteCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');
const { docClient } = require('../db');
const { addDays, isValidDateStr } = require('../utils/dates');

const TRAINS_TABLE = process.env.TRAINS_TABLE || 'TrainReminders';
const DEFAULT_ARP_DAYS = 60;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function buildIsoIST(dateStr, hh, mm) {
  return `${dateStr}T${pad2(hh)}:${pad2(mm)}:00+05:30`;
}

function computeBookingWindow({ booking_type, travel_date, origin_offset_days = 0, booking_datetime_ist, arp_days = DEFAULT_ARP_DAYS }) {
  const type = String(booking_type || 'NORMAL').toUpperCase();
  if (type === 'CUSTOM') {
    if (!booking_datetime_ist || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(booking_datetime_ist)) {
      const err = new Error('Invalid custom booking_datetime_ist');
      err.statusCode = 400;
      throw err;
    }
    const normalized = booking_datetime_ist.length === 16 ? `${booking_datetime_ist}:00+05:30` : booking_datetime_ist;
    const ms = Date.parse(normalized);
    if (isNaN(ms)) {
      const err = new Error('Unparseable booking_datetime_ist');
      err.statusCode = 400;
      throw err;
    }
    return {
      booking_type: 'CUSTOM',
      booking_date: normalized.slice(0, 10),
      booking_datetime_ist: normalized,
      booking_epoch_ms: ms
    };
  }

  if (!isValidDateStr(travel_date)) {
    const err = new Error('Invalid travel_date (YYYY-MM-DD)');
    err.statusCode = 400;
    throw err;
  }
  const offset = Number(origin_offset_days) || 0;
  let bookingDate;
  let hh = 8;
  let mm = 0;

  if (type === 'TATKAL_AC') {
    bookingDate = addDays(travel_date, -1 + offset);
    hh = 10;
  } else if (type === 'TATKAL_NON_AC') {
    bookingDate = addDays(travel_date, -1 + offset);
    hh = 11;
  } else {
    bookingDate = addDays(travel_date, -arp_days);
    hh = 8;
  }

  const iso = buildIsoIST(bookingDate, hh, mm);
  return {
    booking_type: ['TATKAL_AC', 'TATKAL_NON_AC'].includes(type) ? type : 'NORMAL',
    booking_date: bookingDate,
    booking_datetime_ist: iso,
    booking_epoch_ms: Date.parse(iso)
  };
}

function buildStages(bookingEpochMs, stagePrefs = {}, nowMs = Date.now(), stage1Mode = 'DAY_BEFORE_9AM') {
  const bDate = new Date(bookingEpochMs + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const prevDate = addDays(bDate, -1);
  const stage1Iso = stage1Mode === 'EVENING_8PM' ? buildIsoIST(prevDate, 20, 0) : buildIsoIST(prevDate, 9, 0);
  const stage1Ms = Date.parse(stage1Iso);
  const stage2Ms = bookingEpochMs - 30 * 60 * 1000;
  const stage3Ms = bookingEpochMs - 5 * 60 * 1000;

  const toIstIso = (ms) => {
    const d = new Date(ms + 5.5 * 3600 * 1000);
    return `${d.toISOString().slice(0, 19)}+05:30`;
  };

  const mkStage = (key, iso, ms, defaultOn = true) => {
    const pref = stagePrefs[key];
    const requested = pref === undefined ? defaultOn : typeof pref === 'boolean' ? pref : pref?.enabled !== false;
    const isPast = ms <= nowMs;
    return {
      enabled: requested && !isPast,
      requested_enabled: requested,
      skipped: requested && isPast,
      at: iso,
      epoch_ms: ms,
      alexa_alert_token: pref?.alexa_alert_token || null
    };
  };

  return {
    day_before_9am: mkStage('day_before_9am', stage1Iso, stage1Ms, true),
    minus_30m: mkStage('minus_30m', toIstIso(stage2Ms), stage2Ms, true),
    minus_5m: mkStage('minus_5m', toIstIso(stage3Ms), stage3Ms, true)
  };
}

function nextTriggerMs(item) {
  if (!item || item.status !== 'ACTIVE') return Number.MAX_SAFE_INTEGER;
  const stages = item.stages || {};
  const now = Date.now();
  const times = Object.values(stages)
    .filter((s) => s && s.enabled && s.epoch_ms > now)
    .map((s) => s.epoch_ms);
  return times.length > 0 ? Math.min(...times) : (item.booking_epoch_ms || Number.MAX_SAFE_INTEGER);
}

async function listTrains(householdId, db = docClient) {
  const res = await db.send(
    new QueryCommand({
      TableName: TRAINS_TABLE,
      KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :prefix)',
      ExpressionAttributeValues: {
        ':hid': householdId,
        ':prefix': 'REM#'
      }
    })
  );
  const items = (res.Items || []).sort((a, b) => {
    if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
    if (a.status !== 'ACTIVE' && b.status === 'ACTIVE') return 1;
    return nextTriggerMs(a) - nextTriggerMs(b);
  });
  return { reminders: items };
}

async function createTrain(householdId, payload = {}, source = 'ui', db = docClient) {
  const win = computeBookingWindow(payload);
  const id = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const stage1Mode = payload.stage1_mode === 'EVENING_8PM' ? 'EVENING_8PM' : 'DAY_BEFORE_9AM';
  const stages = buildStages(win.booking_epoch_ms, payload.stages || {}, Date.now(), stage1Mode);

  const item = {
    householdId,
    sk: `REM#${id}`,
    id,
    label: String(payload.label || 'Train Ticket').trim().slice(0, 80),
    train_no: String(payload.train_no || '').trim().slice(0, 12),
    booking_type: win.booking_type,
    input_mode: win.booking_type === 'CUSTOM' ? 'CUSTOM' : 'TRAVEL_DATE',
    travel_date: win.booking_type === 'CUSTOM' ? null : payload.travel_date,
    origin_offset_days: Number(payload.origin_offset_days) || 0,
    stage1_mode: stage1Mode,
    booking_datetime_ist: win.booking_datetime_ist,
    booking_epoch_ms: win.booking_epoch_ms,
    stages,
    status: 'ACTIVE',
    source,
    updated_at: new Date().toISOString()
  };

  await db.send(new PutCommand({ TableName: TRAINS_TABLE, Item: item }));
  return item;
}

async function updateTrain(householdId, id, payload = {}, db = docClient) {
  const res = await db.send(
    new GetCommand({ TableName: TRAINS_TABLE, Key: { householdId, sk: `REM#${id}` } })
  );
  if (!res.Item) {
    const err = new Error('Reminder not found');
    err.statusCode = 404;
    throw err;
  }
  const merged = { ...res.Item, ...payload };
  const win = computeBookingWindow(merged);
  const stage1Mode = merged.stage1_mode === 'EVENING_8PM' ? 'EVENING_8PM' : 'DAY_BEFORE_9AM';
  const stages = buildStages(win.booking_epoch_ms, payload.stages || res.Item.stages || {}, Date.now(), stage1Mode);

  const updated = {
    ...res.Item,
    label: String(merged.label || 'Train Ticket').trim().slice(0, 80),
    train_no: String(merged.train_no || '').trim().slice(0, 12),
    booking_type: win.booking_type,
    travel_date: win.booking_type === 'CUSTOM' ? null : merged.travel_date,
    origin_offset_days: Number(merged.origin_offset_days) || 0,
    stage1_mode: stage1Mode,
    booking_datetime_ist: win.booking_datetime_ist,
    booking_epoch_ms: win.booking_epoch_ms,
    stages,
    updated_at: new Date().toISOString()
  };
  await db.send(new PutCommand({ TableName: TRAINS_TABLE, Item: updated }));
  return updated;
}

async function markTrainBooked(householdId, id, db = docClient) {
  const res = await db.send(
    new GetCommand({ TableName: TRAINS_TABLE, Key: { householdId, sk: `REM#${id}` } })
  );
  if (!res.Item) {
    const err = new Error('Reminder not found');
    err.statusCode = 404;
    throw err;
  }
  const stages = { ...(res.Item.stages || {}) };
  Object.keys(stages).forEach((k) => {
    stages[k] = { ...stages[k], enabled: false };
  });
  const updated = {
    ...res.Item,
    status: 'BOOKED',
    booked_at: new Date().toISOString(),
    stages,
    updated_at: new Date().toISOString()
  };
  await db.send(new PutCommand({ TableName: TRAINS_TABLE, Item: updated }));
  return updated;
}

async function deleteTrain(householdId, id, db = docClient) {
  await db.send(
    new DeleteCommand({ TableName: TRAINS_TABLE, Key: { householdId, sk: `REM#${id}` } })
  );
  return { id, deleted: true };
}

module.exports = {
  computeBookingWindow,
  buildStages,
  listTrains,
  createTrain,
  updateTrain,
  markTrainBooked,
  deleteTrain
};
