const crypto = require('crypto');
const { resolveAuthContext } = require('./authContext');
const { getMilkRange, putMilkDate, bulkUpsertMilk, settleMilk, payMilkMonth, unpayMilkMonth, updateMilkConfig } = require('./services/milkService');
const { getHindiSummary, getGeoSummary, getMathsSummary } = require('./services/skillsService');
const { listTrains, createTrain, updateTrain, markTrainBooked, deleteTrain } = require('./services/trainService');
const { listReminders, createReminder, updateReminder, markReminderDone, deleteReminder, upsertExternalReminder } = require('./services/reminderService');

const EXTERNAL_HOUSEHOLD_ID = process.env.HOUSEHOLD_ID || 'home';

function verifyExternalApiKey(event) {
  const expected = process.env.EXTERNAL_API_KEY || '';
  if (!expected) return false;
  const headers = event.headers || {};
  const provided = headers['x-api-key'] || headers['X-Api-Key'] || '';
  if (!provided || typeof provided !== 'string') return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

exports.handler = async (event) => {
  try {
    const method = event.requestContext?.http?.method || event.httpMethod;
    const path = event.rawPath || event.path || '';
    const query = event.queryStringParameters || {};
    const body = event.body ? JSON.parse(event.body) : {};

    // External AI Gateway (X-Api-Key auth, scoped strictly to GET/POST /v1/external/reminders)
    if (path.startsWith('/v1/external/')) {
      if (!verifyExternalApiKey(event)) {
        return json(401, { error: 'Unauthorized: invalid or missing X-Api-Key' });
      }
      if (path === '/v1/external/reminders' && method === 'GET') {
        return json(200, await listReminders(EXTERNAL_HOUSEHOLD_ID));
      }
      if (path === '/v1/external/reminders' && method === 'POST') {
        const result = await upsertExternalReminder(EXTERNAL_HOUSEHOLD_ID, body);
        const status = result.upserted === 'created' ? 201 : 200;
        return json(status, result);
      }
      return json(405, { error: 'Method Not Allowed' });
    }

    const auth = await resolveAuthContext(event);

    if (method === 'GET' && path === '/v1/milk') {
      const data = await getMilkRange(auth.householdId, query.from, query.to);
      return json(200, data);
    }

    if (method === 'PUT' && path.startsWith('/v1/milk/') && path !== '/v1/milk/config') {
      const dateStr = path.replace('/v1/milk/', '');
      const entry = await putMilkDate(auth.householdId, dateStr, body.packets, 'ui');
      return json(200, entry);
    }

    if (method === 'POST' && path === '/v1/milk/bulk') {
      const res = await bulkUpsertMilk(auth.householdId, body, 'ui');
      return json(200, res);
    }

    if (method === 'POST' && path === '/v1/milk/pay-month') {
      return json(200, await payMilkMonth(auth.householdId, body));
    }

    if (method === 'DELETE' && path.startsWith('/v1/milk/pay-month/')) {
      const month = path.replace('/v1/milk/pay-month/', '');
      return json(200, await unpayMilkMonth(auth.householdId, month));
    }

    if (method === 'POST' && path === '/v1/milk/settle') {
      const settled = await settleMilk(auth.householdId, body.settled_through);
      return json(200, settled);
    }

    if (method === 'PUT' && path === '/v1/milk/config') {
      const cfg = await updateMilkConfig(auth.householdId, body.default_price_per_packet);
      return json(200, cfg);
    }

    if (method === 'GET' && path === '/v1/hindi/summary') {
      return json(200, await getHindiSummary(auth.alexaUserId));
    }
    if (method === 'GET' && path === '/v1/geo/summary') {
      return json(200, await getGeoSummary(auth.alexaUserId));
    }
    if (method === 'GET' && path === '/v1/maths/summary') {
      return json(200, await getMathsSummary(auth.alexaUserId));
    }

    if (method === 'GET' && path === '/v1/trains') {
      return json(200, await listTrains(auth.householdId));
    }
    if (method === 'POST' && path === '/v1/trains') {
      return json(201, await createTrain(auth.householdId, body, 'ui'));
    }
    if (method === 'PUT' && path.startsWith('/v1/trains/')) {
      const id = path.replace('/v1/trains/', '');
      return json(200, await updateTrain(auth.householdId, id, body));
    }
    if (method === 'POST' && path.startsWith('/v1/trains/') && path.endsWith('/booked')) {
      const id = path.replace('/v1/trains/', '').replace('/booked', '');
      return json(200, await markTrainBooked(auth.householdId, id));
    }
    if (method === 'DELETE' && path.startsWith('/v1/trains/')) {
      const id = path.replace('/v1/trains/', '');
      return json(200, await deleteTrain(auth.householdId, id));
    }

    if (method === 'GET' && path === '/v1/reminders') {
      return json(200, await listReminders(auth.householdId));
    }
    if (method === 'POST' && path === '/v1/reminders') {
      return json(201, await createReminder(auth.householdId, body, 'ui'));
    }
    if (method === 'PUT' && path.startsWith('/v1/reminders/')) {
      const id = path.replace('/v1/reminders/', '');
      return json(200, await updateReminder(auth.householdId, id, body));
    }
    if (method === 'POST' && path.startsWith('/v1/reminders/') && path.endsWith('/done')) {
      const id = path.replace('/v1/reminders/', '').replace('/done', '');
      return json(200, await markReminderDone(auth.householdId, id));
    }
    if (method === 'DELETE' && path.startsWith('/v1/reminders/')) {
      const id = path.replace('/v1/reminders/', '');
      return json(200, await deleteReminder(auth.householdId, id));
    }

    return json(404, { error: 'Not Found' });
  } catch (err) {
    return json(err.statusCode || 500, { error: err.message || 'Internal Server Error' });
  }
};
