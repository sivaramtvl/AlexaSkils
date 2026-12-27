const { GetCommand, PutCommand, DeleteCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');
const { docClient } = require('../db');
const { addDays } = require('../utils/dates');

const REMINDERS_TABLE = process.env.REMINDERS_TABLE || 'HouseholdReminders';
const VALID_CATEGORIES = ['BILL', 'DEADLINE', 'ERRAND', 'CUSTOM'];
const VALID_REPEATS = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'EVEN_MONTHS', 'ODD_MONTHS', 'CUSTOM_MONTHS'];
const VALID_DELIVERIES = ['NOTIF', 'BANNER', 'FULL_ALARM'];
const VALID_PRIORITIES = ['GENTLE', 'PERSISTENT', 'MUST_DISMISS'];

const AMBER = '#D97706';
const RED = '#DC2626';
const EMERALD = '#10B981';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function daysInMonth(year, month1Based) {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function normalizeIstIso(input) {
  if (!input || typeof input !== 'string') {
    const err = new Error('Invalid target_datetime_ist');
    err.statusCode = 400;
    throw err;
  }
  const trimmed = input.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) {
    const err = new Error('target_datetime_ist must be YYYY-MM-DDTHH:mm[:ss]+05:30');
    err.statusCode = 400;
    throw err;
  }
  let normalized = trimmed;
  if (trimmed.length === 16) normalized = `${trimmed}:00+05:30`;
  else if (trimmed.length === 19) normalized = `${trimmed}+05:30`;
  const ms = Date.parse(normalized);
  if (isNaN(ms)) {
    const err = new Error('Unparseable target_datetime_ist');
    err.statusCode = 400;
    throw err;
  }
  return { iso: normalized, epochMs: ms };
}

function toIstIso(epochMs) {
  const d = new Date(epochMs + 5.5 * 3600 * 1000);
  return `${d.toISOString().slice(0, 19)}+05:30`;
}

function extractIstParts(isoIst) {
  const m = String(isoIst).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) throw new Error(`Invalid IST ISO: ${isoIst}`);
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hh: Number(m[4]),
    mm: Number(m[5]),
    ss: Number(m[6] || 0)
  };
}

function sanitizeRepeatMonths(months, repeat, fallbackMonth = 1) {
  const rep = String(repeat || 'NONE').toUpperCase();
  if (rep === 'EVEN_MONTHS') return [2, 4, 6, 8, 10, 12];
  if (rep === 'ODD_MONTHS') return [1, 3, 5, 7, 9, 11];
  if (rep === 'CUSTOM_MONTHS') {
    const clean = Array.from(
      new Set(
        (Array.isArray(months) ? months : [])
          .map((m) => Number(m))
          .filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
      )
    ).sort((a, b) => a - b);
    return clean.length > 0 ? clean : [Math.min(12, Math.max(1, Number(fallbackMonth) || 1))];
  }
  return [];
}

/**
 * Advances an IST ISO timestamp by one repeat cycle.
 * Supports MONTHLY, EVEN_MONTHS, ODD_MONTHS, and CUSTOM_MONTHS (sorted 1..12).
 * Clamps day 29/30/31 to the target month's last valid day (e.g. Jan 31 -> Feb 28/29)
 * while preserving anchorDay so Mar restores to 31.
 */
function advanceDateIst(isoIst, repeat = 'NONE', anchorDay = null, repeatMonths = []) {
  const rep = String(repeat || 'NONE').toUpperCase();
  if (rep === 'NONE') return isoIst;
  const p = extractIstParts(isoIst);
  const timePart = `${pad2(p.hh)}:${pad2(p.mm)}:${pad2(p.ss)}+05:30`;
  const datePart = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;

  if (rep === 'DAILY') {
    return `${addDays(datePart, 1)}T${timePart}`;
  }
  if (rep === 'WEEKLY') {
    return `${addDays(datePart, 7)}T${timePart}`;
  }
  if (rep === 'MONTHLY' || rep === 'EVEN_MONTHS' || rep === 'ODD_MONTHS' || rep === 'CUSTOM_MONTHS') {
    const targetAnchor = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : p.day;
    const months = rep === 'MONTHLY'
      ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
      : sanitizeRepeatMonths(repeatMonths, rep, p.month);
    const nextInYear = months.find((m) => m > p.month);
    const nextYear = nextInYear !== undefined ? p.year : p.year + 1;
    const nextMonth = nextInYear !== undefined ? nextInYear : months[0];
    const clampedDay = Math.min(targetAnchor, daysInMonth(nextYear, nextMonth));
    return `${nextYear}-${pad2(nextMonth)}-${pad2(clampedDay)}T${timePart}`;
  }
  return isoIst;
}

function buildEchoCallout(title, category, stageLabel, actionLabel = '') {
  const catText = category === 'BILL' ? 'bill payment reminder' : category === 'DEADLINE' ? 'critical deadline' : category === 'ERRAND' ? 'household errand' : 'household reminder';
  const cta = actionLabel ? ` Open ${actionLabel} right after this alert.` : '';
  return `Household ${catText}! Your reminder for ${title} is coming up: ${stageLabel}. Please check the details in SPV Alexa and take care of it on time.${cta} Repeating: ${title}, ${stageLabel}. Please do not miss this reminder!`;
}

function sanitizeSnoozeMinutes(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n <= 0) return 60;
  return Math.min(10080, Math.max(5, n));
}

function sanitizeAction(action) {
  if (!action || typeof action !== 'object') return null;
  const label = String(action.label || '').trim().slice(0, 32);
  const pkg = String(action.package || '').trim().slice(0, 120);
  const url = String(action.url || '').trim().slice(0, 300);
  if (!label && !pkg && !url) return null;
  return {
    label: label || 'Open',
    package: pkg || null,
    url: url || null
  };
}

function defaultChannelsForCategory(category) {
  const cat = String(category || 'CUSTOM').toUpperCase();
  if (cat === 'BILL') return { notif: true, banner: true, alarm: false };
  if (cat === 'DEADLINE') return { notif: true, banner: true, alarm: true };
  return { notif: true, banner: false, alarm: false };
}

function sanitizeChannels(channels, fallbackCategory = 'CUSTOM', priority = null) {
  let raw;
  if (channels && typeof channels === 'object') {
    raw = {
      notif: Boolean(channels.notif),
      banner: Boolean(channels.banner),
      alarm: Boolean(channels.alarm)
    };
  } else if (priority === 'MUST_DISMISS') {
    raw = { notif: true, banner: true, alarm: true };
  } else if (priority === 'PERSISTENT') {
    raw = { notif: true, banner: true, alarm: false };
  } else if (priority === 'GENTLE') {
    raw = { notif: true, banner: false, alarm: false };
  } else {
    raw = defaultChannelsForCategory(fallbackCategory);
  }
  if (!raw.notif && !raw.banner && !raw.alarm) {
    raw.notif = true;
  }
  return raw;
}

function deliveryFromChannels(ch) {
  if (ch.alarm) return { delivery: 'FULL_ALARM', color: RED };
  if (ch.banner) return { delivery: 'BANNER', color: AMBER };
  return { delivery: 'NOTIF', color: EMERALD };
}

function mkStage(def, nowMs, existingToken = null) {
  const { iso, epochMs } = normalizeIstIso(def.at);
  const requested = def.requested_enabled !== false && def.enabled !== false;
  const isPast = epochMs <= nowMs;
  const fallbackDelivery = VALID_DELIVERIES.includes(String(def.delivery || '').toUpperCase())
    ? String(def.delivery).toUpperCase()
    : 'NOTIF';
  const ch = def.channels
    ? sanitizeChannels(def.channels)
    : (fallbackDelivery === 'FULL_ALARM'
      ? { notif: true, banner: true, alarm: true }
      : fallbackDelivery === 'BANNER'
      ? { notif: true, banner: true, alarm: false }
      : { notif: true, banner: false, alarm: false });
  const derived = deliveryFromChannels(ch);
  return {
    key: String(def.key || 'stage').trim().slice(0, 32),
    label: String(def.label || 'Reminder').trim().slice(0, 60),
    at: iso,
    epoch_ms: epochMs,
    channels: ch,
    delivery: derived.delivery,
    color: /^#[0-9A-Fa-f]{6}$/.test(def.color || '') ? def.color : derived.color,
    echo_callout: Boolean(def.echo_callout),
    echo_text: def.echo_text ? String(def.echo_text).slice(0, 320) : '',
    alexa_alert_token: def.alexa_alert_token || existingToken || null,
    enabled: requested && !isPast,
    requested_enabled: requested,
    skipped: requested && isPast
  };
}

function buildDefaultStages({ category, targetIso, title, priority, channels = null, echoCallout = false, action = null, customStages = null, nowMs = Date.now(), existingStages = [] }) {
  const { iso: normTarget, epochMs: targetMs } = normalizeIstIso(targetIso);
  const targetDate = normTarget.slice(0, 10);
  const tokenByKey = new Map();
  (Array.isArray(existingStages) ? existingStages : []).forEach((s) => {
    if (s && s.key && s.alexa_alert_token) tokenByKey.set(s.key, s.alexa_alert_token);
  });

  if (Array.isArray(customStages) && customStages.length > 0) {
    return customStages.map((s, idx) => {
      const key = String(s.key || `stage_${idx + 1}`);
      const wantEcho = Boolean(s.echo_callout);
      return mkStage(
        {
          ...s,
          key,
          echo_callout: wantEcho,
          echo_text: s.echo_text || (wantEcho ? buildEchoCallout(title, category, s.label || 'Reminder', action?.label || '') : '')
        },
        nowMs,
        tokenByKey.get(key) || null
      );
    });
  }

  const cat = VALID_CATEGORIES.includes(category) ? category : 'CUSTOM';
  const ch = sanitizeChannels(channels, cat, priority);
  let defs = [];

  if (cat === 'BILL') {
    const prevDate = addDays(targetDate, -1);
    defs = [
      { key: 'day_before_9am', label: 'Due tomorrow (9:00 AM)', at: `${prevDate}T09:00:00+05:30`, channels: { notif: true, banner: false, alarm: false }, echo_callout: echoCallout },
      { key: 'due_day_10am', label: 'Due today (10:00 AM)', at: `${targetDate}T10:00:00+05:30`, channels: ch, echo_callout: echoCallout }
    ];
  } else if (cat === 'DEADLINE') {
    defs = [
      { key: 'minus_30m', label: '30 mins before', at: toIstIso(targetMs - 30 * 60 * 1000), channels: sanitizeChannels({ notif: ch.notif, banner: ch.banner, alarm: false }), echo_callout: echoCallout },
      { key: 'minus_5m', label: '5 mins before (final)', at: toIstIso(targetMs - 5 * 60 * 1000), channels: ch, echo_callout: echoCallout }
    ];
  } else if (cat === 'ERRAND') {
    defs = [
      { key: 'minus_15m', label: '15 mins before', at: toIstIso(targetMs - 15 * 60 * 1000), channels: ch, echo_callout: echoCallout }
    ];
  } else {
    defs = [
      { key: 'at_time', label: 'At reminder time', at: normTarget, channels: ch, echo_callout: echoCallout }
    ];
  }

  return defs.map((d) =>
    mkStage(
      {
        ...d,
        echo_text: d.echo_callout ? buildEchoCallout(title, cat, d.label, action?.label || '') : ''
      },
      nowMs,
      tokenByKey.get(d.key) || null
    )
  );
}

function nextTriggerMs(item, nowMs = Date.now()) {
  if (!item || item.status !== 'ACTIVE') return Number.MAX_SAFE_INTEGER;
  const times = (item.stages || [])
    .filter((s) => s && s.enabled && s.epoch_ms > nowMs)
    .map((s) => s.epoch_ms);
  return times.length > 0 ? Math.min(...times) : (Date.parse(item.target_datetime_ist) || Number.MAX_SAFE_INTEGER);
}

async function listReminders(householdId, db = docClient) {
  const res = await db.send(
    new QueryCommand({
      TableName: REMINDERS_TABLE,
      KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :prefix)',
      ExpressionAttributeValues: {
        ':hid': householdId,
        ':prefix': 'REM#'
      }
    })
  );
  const nowMs = Date.now();
  const items = (res.Items || []).sort((a, b) => {
    if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
    if (a.status !== 'ACTIVE' && b.status === 'ACTIVE') return 1;
    return nextTriggerMs(a, nowMs) - nextTriggerMs(b, nowMs);
  });
  return { reminders: items };
}

async function createReminder(householdId, payload = {}, source = 'ui', db = docClient, nowMs = Date.now()) {
  const category = VALID_CATEGORIES.includes(String(payload.category || '').toUpperCase())
    ? String(payload.category).toUpperCase()
    : 'CUSTOM';
  const title = String(payload.title || '').trim().slice(0, 80);
  if (!title) {
    const err = new Error('title is required');
    err.statusCode = 400;
    throw err;
  }
  const repeat = VALID_REPEATS.includes(String(payload.repeat || '').toUpperCase())
    ? String(payload.repeat).toUpperCase()
    : (category === 'BILL' ? 'MONTHLY' : 'NONE');
  const { iso: targetIso, epochMs: targetMs } = normalizeIstIso(payload.target_datetime_ist);
  const targetParts = extractIstParts(targetIso);
  const anchorDay = targetParts.day;
  const repeatMonths = sanitizeRepeatMonths(payload.repeat_months, repeat, targetParts.month);
  const action = sanitizeAction(payload.action);
  const echoCallout = Boolean(payload.echo_callout);
  const snoozeMinutes = sanitizeSnoozeMinutes(payload.snooze_minutes);
  const channels = sanitizeChannels(payload.channels, category, payload.priority);

  const stages = buildDefaultStages({
    category,
    targetIso,
    title,
    priority: payload.priority,
    channels,
    echoCallout,
    action,
    customStages: payload.stages,
    nowMs
  });

  const id = `hrem_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
  const item = {
    householdId,
    sk: `REM#${id}`,
    id,
    category,
    title,
    notes: String(payload.notes || '').trim().slice(0, 300),
    target_datetime_ist: targetIso,
    target_epoch_ms: targetMs,
    anchor_day: anchorDay,
    repeat,
    repeat_months: repeatMonths,
    snooze_minutes: snoozeMinutes,
    channels,
    priority: channels.alarm ? 'MUST_DISMISS' : channels.banner ? 'PERSISTENT' : 'GENTLE',
    echo_callout: echoCallout,
    action,
    stages,
    status: 'ACTIVE',
    source,
    external_ref: payload.external_ref ? String(payload.external_ref).trim().slice(0, 80) : null,
    updated_at: new Date(nowMs).toISOString()
  };

  await db.send(new PutCommand({ TableName: REMINDERS_TABLE, Item: item }));
  return item;
}

async function updateReminder(householdId, id, payload = {}, db = docClient, nowMs = Date.now()) {
  const res = await db.send(
    new GetCommand({ TableName: REMINDERS_TABLE, Key: { householdId, sk: `REM#${id}` } })
  );
  if (!res.Item) {
    const err = new Error('Reminder not found');
    err.statusCode = 404;
    throw err;
  }
  const existing = res.Item;
  const category = payload.category !== undefined
    ? (VALID_CATEGORIES.includes(String(payload.category).toUpperCase()) ? String(payload.category).toUpperCase() : existing.category)
    : existing.category;
  const title = payload.title !== undefined ? String(payload.title).trim().slice(0, 80) : existing.title;
  if (!title) {
    const err = new Error('title is required');
    err.statusCode = 400;
    throw err;
  }
  const repeat = payload.repeat !== undefined
    ? (VALID_REPEATS.includes(String(payload.repeat).toUpperCase()) ? String(payload.repeat).toUpperCase() : existing.repeat)
    : existing.repeat;
  const { iso: targetIso, epochMs: targetMs } = payload.target_datetime_ist !== undefined
    ? normalizeIstIso(payload.target_datetime_ist)
    : { iso: existing.target_datetime_ist, epochMs: existing.target_epoch_ms };
  const targetParts = extractIstParts(targetIso);
  const anchorDay = payload.target_datetime_ist !== undefined
    ? targetParts.day
    : (existing.anchor_day || targetParts.day);
  const repeatMonths = sanitizeRepeatMonths(
    payload.repeat_months !== undefined ? payload.repeat_months : existing.repeat_months,
    repeat,
    targetParts.month
  );
  const action = payload.action !== undefined ? sanitizeAction(payload.action) : existing.action;
  const snoozeMinutes = payload.snooze_minutes !== undefined
    ? sanitizeSnoozeMinutes(payload.snooze_minutes)
    : sanitizeSnoozeMinutes(existing.snooze_minutes);
  const priority = payload.priority !== undefined && VALID_PRIORITIES.includes(String(payload.priority).toUpperCase())
    ? String(payload.priority).toUpperCase()
    : existing.priority;
  const channels = payload.channels !== undefined
    ? sanitizeChannels(payload.channels, category, priority)
    : (existing.channels ? sanitizeChannels(existing.channels, category, priority) : sanitizeChannels(null, category, priority));
  const echoCallout = payload.echo_callout !== undefined ? Boolean(payload.echo_callout) : Boolean(existing.echo_callout);

  const stages = buildDefaultStages({
    category,
    targetIso,
    title,
    priority,
    channels,
    echoCallout,
    action,
    customStages: payload.stages !== undefined ? payload.stages : null,
    nowMs,
    existingStages: existing.stages || []
  });

  const updated = {
    ...existing,
    category,
    title,
    notes: payload.notes !== undefined ? String(payload.notes).trim().slice(0, 300) : existing.notes,
    target_datetime_ist: targetIso,
    target_epoch_ms: targetMs,
    anchor_day: anchorDay,
    repeat,
    repeat_months: repeatMonths,
    snooze_minutes: snoozeMinutes,
    channels,
    priority: channels.alarm ? 'MUST_DISMISS' : channels.banner ? 'PERSISTENT' : 'GENTLE',
    echo_callout: echoCallout,
    action,
    stages,
    external_ref: payload.external_ref !== undefined
      ? (payload.external_ref ? String(payload.external_ref).trim().slice(0, 80) : null)
      : (existing.external_ref || null),
    updated_at: new Date(nowMs).toISOString()
  };

  await db.send(new PutCommand({ TableName: REMINDERS_TABLE, Item: updated }));
  return updated;
}

async function markReminderDone(householdId, id, db = docClient, nowMs = Date.now()) {
  const res = await db.send(
    new GetCommand({ TableName: REMINDERS_TABLE, Key: { householdId, sk: `REM#${id}` } })
  );
  if (!res.Item) {
    const err = new Error('Reminder not found');
    err.statusCode = 404;
    throw err;
  }
  const existing = res.Item;
  const repeat = String(existing.repeat || 'NONE').toUpperCase();

  if (repeat === 'NONE') {
    const disabledStages = (existing.stages || []).map((s) => ({ ...s, enabled: false }));
    const doneItem = {
      ...existing,
      status: 'DONE',
      completed_at: new Date(nowMs).toISOString(),
      stages: disabledStages,
      updated_at: new Date(nowMs).toISOString()
    };
    await db.send(new PutCommand({ TableName: REMINDERS_TABLE, Item: doneItem }));
    return doneItem;
  }

  const anchorDay = existing.anchor_day || extractIstParts(existing.target_datetime_ist).day;
  const repeatMonths = existing.repeat_months || [];
  let nextTargetIso = advanceDateIst(existing.target_datetime_ist, repeat, anchorDay, repeatMonths);
  let nextTargetMs = Date.parse(nextTargetIso);
  let guard = 0;
  while (nextTargetMs <= nowMs && guard < 400) {
    nextTargetIso = advanceDateIst(nextTargetIso, repeat, anchorDay, repeatMonths);
    nextTargetMs = Date.parse(nextTargetIso);
    guard += 1;
  }

  const rolledStages = buildDefaultStages({
    category: existing.category,
    targetIso: nextTargetIso,
    title: existing.title,
    priority: existing.priority,
    channels: existing.channels || null,
    echoCallout: existing.echo_callout,
    action: existing.action,
    nowMs,
    existingStages: []
  });

  const rolled = {
    ...existing,
    status: 'ACTIVE',
    target_datetime_ist: nextTargetIso,
    target_epoch_ms: nextTargetMs,
    anchor_day: anchorDay,
    snooze_minutes: sanitizeSnoozeMinutes(existing.snooze_minutes),
    last_completed_at: new Date(nowMs).toISOString(),
    stages: rolledStages,
    updated_at: new Date(nowMs).toISOString()
  };
  await db.send(new PutCommand({ TableName: REMINDERS_TABLE, Item: rolled }));
  return rolled;
}

async function deleteReminder(householdId, id, db = docClient) {
  await db.send(
    new DeleteCommand({ TableName: REMINDERS_TABLE, Key: { householdId, sk: `REM#${id}` } })
  );
  return { id, deleted: true };
}

const EXTERNAL_ACTIVE_CAP = 50;
const EXPLICIT_IST_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?\+05:30$/;
const ECHO_SYNC_NOTE = "Phone auto-arms within 15 min via WorkManager. Say 'Alexa, ask my household reminder to sync reminders' for Echo Plus.";

async function upsertExternalReminder(householdId, payload = {}, db = docClient, nowMs = Date.now()) {
  const dtRaw = String(payload.target_datetime_ist || '').trim();
  if (!EXPLICIT_IST_REGEX.test(dtRaw)) {
    const err = new Error('target_datetime_ist must include explicit +05:30 IST offset');
    err.statusCode = 400;
    throw err;
  }

  const source = String(payload.source || 'ai_gateway').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'ai_gateway';
  const externalRef = payload.external_ref ? String(payload.external_ref).trim().slice(0, 80) : null;

  const { reminders } = await listReminders(householdId, db);
  if (externalRef) {
    const doneMatch = reminders.find((r) => r.external_ref === externalRef && r.status === 'DONE');
    if (doneMatch) {
      return { skipped: true, reason: 'already_done', reminder: doneMatch };
    }
    const activeMatch = reminders.find((r) => r.external_ref === externalRef && r.status === 'ACTIVE');
    if (activeMatch) {
      const updated = await updateReminder(
        householdId,
        activeMatch.id,
        { ...payload, external_ref: externalRef },
        db,
        nowMs
      );
      const out = { upserted: 'updated', reminder: updated };
      if (updated.echo_callout) out.echo_sync_note = ECHO_SYNC_NOTE;
      return out;
    }
  }

  const activeExternalCount = reminders.filter(
    (r) => r.status === 'ACTIVE' && r.source !== 'ui' && r.source !== 'alexa'
  ).length;
  if (activeExternalCount >= EXTERNAL_ACTIVE_CAP) {
    const err = new Error(`External active reminder limit (${EXTERNAL_ACTIVE_CAP}) reached`);
    err.statusCode = 429;
    throw err;
  }

  const effectiveRepeat = payload.repeat !== undefined
    ? payload.repeat
    : (externalRef ? 'NONE' : payload.repeat);
  const created = await createReminder(
    householdId,
    { ...payload, repeat: effectiveRepeat, external_ref: externalRef },
    source,
    db,
    nowMs
  );
  const out = { upserted: 'created', reminder: created };
  if (created.echo_callout) out.echo_sync_note = ECHO_SYNC_NOTE;
  return out;
}

module.exports = {
  REMINDERS_TABLE,
  defaultChannelsForCategory,
  sanitizeRepeatMonths,
  advanceDateIst,
  buildDefaultStages,
  buildEchoCallout,
  listReminders,
  createReminder,
  updateReminder,
  markReminderDone,
  deleteReminder,
  upsertExternalReminder
};
