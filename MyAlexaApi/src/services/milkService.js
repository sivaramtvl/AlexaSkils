const { GetCommand, PutCommand, DeleteCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');
const { docClient } = require('../db');
const { todayIST, addDays, isValidDateStr } = require('../utils/dates');

const MILK_TABLE = process.env.MILK_TABLE || 'MilkTracker';

async function getConfig(householdId, db = docClient) {
  const res = await db.send(
    new GetCommand({
      TableName: MILK_TABLE,
      Key: { householdId, sk: 'CONFIG' }
    })
  );
  return res.Item || { householdId, sk: 'CONFIG', default_price_per_packet: 22, last_settled_date: null };
}

async function getMilkRange(householdId, fromDate, toDate, db = docClient) {
  const config = await getConfig(householdId, db);
  const to = isValidDateStr(toDate) ? toDate : todayIST();
  const from = isValidDateStr(fromDate)
    ? fromDate
    : config.last_settled_date
    ? addDays(config.last_settled_date, 1)
    : `${to.slice(0, 7)}-01`;

  const res = await db.send(
    new QueryCommand({
      TableName: MILK_TABLE,
      KeyConditionExpression: 'householdId = :hid AND sk BETWEEN :from AND :to',
      ExpressionAttributeValues: {
        ':hid': householdId,
        ':from': `DATE#${from}`,
        ':to': `DATE#${to}`
      }
    })
  );

  const entries = (res.Items || []).map((item) => ({
    date: item.sk.replace('DATE#', ''),
    packets: item.packets,
    price_at_date: item.price_at_date,
    source: item.source
  }));

  let total_packets = 0;
  let skipped_days = 0;
  let total_amount = 0;
  for (const e of entries) {
    total_packets += e.packets;
    if (e.packets === 0) skipped_days += 1;
    total_amount += e.packets * e.price_at_date;
  }

  const paidRes = await db.send(
    new GetCommand({
      TableName: MILK_TABLE,
      Key: { householdId, sk: `PAID#${from.slice(0, 7)}` }
    })
  );

  return {
    config,
    range: { from, to },
    entries,
    summary: { total_packets, skipped_days, total_amount },
    paid: paidRes.Item || null
  };
}

async function putMilkDate(householdId, dateStr, packets, source = 'ui', db = docClient) {
  if (!isValidDateStr(dateStr)) {
    const err = new Error('Invalid date format (YYYY-MM-DD)');
    err.statusCode = 400;
    throw err;
  }
  const pkt = Number(packets);
  if (!Number.isInteger(pkt) || pkt < 0 || pkt > 20) {
    const err = new Error('packets must be an integer between 0 and 20');
    err.statusCode = 400;
    throw err;
  }

  const existingRes = await db.send(
    new GetCommand({ TableName: MILK_TABLE, Key: { householdId, sk: `DATE#${dateStr}` } })
  );
  const config = await getConfig(householdId, db);
  const price = existingRes.Item?.price_at_date ?? config.default_price_per_packet ?? 22;
  const item = {
    householdId,
    sk: `DATE#${dateStr}`,
    packets: pkt,
    price_at_date: price,
    source,
    updated_at: new Date().toISOString()
  };

  await db.send(new PutCommand({ TableName: MILK_TABLE, Item: item }));
  return { date: dateStr, packets: pkt, price_at_date: price, source };
}

async function settleMilk(householdId, settledThrough, db = docClient) {
  if (!isValidDateStr(settledThrough)) {
    const err = new Error('Invalid settled_through date');
    err.statusCode = 400;
    throw err;
  }
  const rangeData = await getMilkRange(householdId, null, settledThrough, db);
  const settleItem = {
    householdId,
    sk: `SETTLE#${settledThrough}`,
    from: rangeData.range.from,
    to: settledThrough,
    total_packets: rangeData.summary.total_packets,
    amount: rangeData.summary.total_amount,
    settled_at: new Date().toISOString()
  };
  await db.send(new PutCommand({ TableName: MILK_TABLE, Item: settleItem }));

  const newConfig = { ...rangeData.config, householdId, sk: 'CONFIG', last_settled_date: settledThrough };
  await db.send(new PutCommand({ TableName: MILK_TABLE, Item: newConfig }));
  return settleItem;
}

async function updateMilkConfig(householdId, defaultPrice, db = docClient) {
  const price = Number(defaultPrice);
  if (!Number.isFinite(price) || price <= 0) {
    const err = new Error('Invalid default_price_per_packet');
    err.statusCode = 400;
    throw err;
  }
  const config = await getConfig(householdId, db);
  const updated = { ...config, householdId, sk: 'CONFIG', default_price_per_packet: price };
  await db.send(new PutCommand({ TableName: MILK_TABLE, Item: updated }));
  return updated;
}

async function bulkUpsertMilk(householdId, { from, to, packets, note, only_unlogged }, source = 'ui', db = docClient) {
  if (!isValidDateStr(from) || !isValidDateStr(to) || from > to) {
    const err = new Error('Invalid date range');
    err.statusCode = 400;
    throw err;
  }
  const pkt = Number(packets);
  if (!Number.isInteger(pkt) || pkt < 0 || pkt > 20) {
    const err = new Error('packets must be an integer between 0 and 20');
    err.statusCode = 400;
    throw err;
  }

  const existing = only_unlogged ? await getMilkRange(householdId, from, to, db) : null;
  const existingDates = new Set((existing?.entries || []).map((e) => e.date));

  const updated = [];
  let cur = from;
  while (cur <= to) {
    if (!only_unlogged || !existingDates.has(cur)) {
      const entry = await putMilkDate(householdId, cur, pkt, source, db);
      updated.push(entry);
    }
    cur = addDays(cur, 1);
  }
  return { count: updated.length, entries: updated };
}

async function payMilkMonth(householdId, { month, payment_method = 'UPI', payment_note = '' }, db = docClient) {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    const err = new Error('Invalid month format (YYYY-MM)');
    err.statusCode = 400;
    throw err;
  }
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const to = `${month}-${String(lastDay).padStart(2, '0')}`;

  const rangeData = await getMilkRange(householdId, from, to, db);
  const paidItem = {
    householdId,
    sk: `PAID#${month}`,
    month,
    total_packets: rangeData.summary.total_packets,
    amount: rangeData.summary.total_amount,
    payment_method,
    payment_note,
    paid_at: new Date().toISOString()
  };
  await db.send(new PutCommand({ TableName: MILK_TABLE, Item: paidItem }));
  return paidItem;
}

async function unpayMilkMonth(householdId, month, db = docClient) {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    const err = new Error('Invalid month format (YYYY-MM)');
    err.statusCode = 400;
    throw err;
  }
  await db.send(new DeleteCommand({ TableName: MILK_TABLE, Key: { householdId, sk: `PAID#${month}` } }));
  return { month, paid: false };
}

module.exports = { getMilkRange, putMilkDate, bulkUpsertMilk, settleMilk, payMilkMonth, unpayMilkMonth, updateMilkConfig };
