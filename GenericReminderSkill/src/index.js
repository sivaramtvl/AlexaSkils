const Alexa = require('ask-sdk-core');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, QueryCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');
const { advanceDateIst, extractIstParts, buildEchoCallout, buildVoiceStages } = require('./reminderMath');

const TABLE = process.env.REMINDERS_TABLE || 'HouseholdReminders';
const HOUSEHOLD_ID = process.env.HOUSEHOLD_ID || 'home';
const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' }));

async function scheduleAlexaReminder(handlerInput, scheduledIsoIst, text) {
  try {
    const client = handlerInput.serviceClientFactory.getReminderManagementServiceClient();
    const res = await client.createReminder({
      requestTime: new Date().toISOString(),
      trigger: {
        type: 'SCHEDULED_ABSOLUTE',
        scheduledTime: scheduledIsoIst.slice(0, 19),
        timeZoneId: 'Asia/Kolkata'
      },
      alertInfo: {
        spokenInfo: { content: [{ locale: 'en-IN', text }] }
      },
      pushNotification: { status: 'ENABLED' }
    });
    return res.alertToken || null;
  } catch (err) {
    console.warn('Reminders API skipped:', err.message);
    return null;
  }
}

async function scheduleStagesOnEcho(handlerInput, item) {
  let scheduled = 0;
  const nowMs = Date.now();
  for (const st of item.stages || []) {
    if (!st.enabled || !st.echo_callout || st.alexa_alert_token || st.epoch_ms <= nowMs) continue;
    const text = st.echo_text || buildEchoCallout(item.title, item.category, st.label, item.action?.label || '');
    const token = await scheduleAlexaReminder(handlerInput, st.at, text);
    if (token) {
      st.alexa_alert_token = token;
      scheduled += 1;
    }
  }
  return scheduled;
}

const LaunchRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
  handle: (h) =>
    h.responseBuilder
      .speak('Welcome to My Household Reminder! Say remind me to pay the EB bill on the 15th at 10 AM, what reminders are coming up, mark a reminder done, or sync reminders.')
      .reprompt('What would you like to be reminded about?')
      .withShouldEndSession(false)
      .getResponse()
};

const SetReminderHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'SetReminderIntent',
  async handle(h) {
    const title = (Alexa.getSlotValue(h.requestEnvelope, 'title') || '').trim().slice(0, 80);
    const dateSlot = Alexa.getSlotValue(h.requestEnvelope, 'date');
    const timeSlot = Alexa.getSlotValue(h.requestEnvelope, 'time') || '10:00';
    if (!title) {
      return h.responseBuilder.speak('What should I remind you about?').reprompt('Tell me the reminder title.').getResponse();
    }
    if (!dateSlot || !/^\d{4}-\d{2}-\d{2}$/.test(dateSlot)) {
      return h.responseBuilder.speak('Please give me a full date, like January 15th.').reprompt('Which date?').getResponse();
    }
    const hhmm = /^\d{2}:\d{2}/.test(timeSlot) ? timeSlot.slice(0, 5) : '10:00';
    const targetIsoIst = `${dateSlot}T${hhmm}:00+05:30`;
    const nowMs = Date.now();
    const id = `hrem_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    const item = {
      householdId: HOUSEHOLD_ID,
      sk: `REM#${id}`,
      id,
      category: 'CUSTOM',
      title,
      notes: '',
      target_datetime_ist: targetIsoIst,
      target_epoch_ms: Date.parse(targetIsoIst),
      anchor_day: extractIstParts(targetIsoIst).day,
      repeat: 'NONE',
      priority: 'GENTLE',
      echo_callout: true,
      action: null,
      stages: buildVoiceStages(title, targetIsoIst, nowMs),
      status: 'ACTIVE',
      source: 'alexa',
      updated_at: new Date(nowMs).toISOString()
    };

    const scheduled = await scheduleStagesOnEcho(h, item);
    await docClient.send(new PutCommand({ TableName: TABLE, Item: item }));

    const echoMsg = scheduled > 0 ? 'Echo alert scheduled.' : 'Saved to SPV Alexa! Enable Reminders permission in the Alexa app for Echo callouts.';
    return h.responseBuilder
      .speak(`Done! I set a reminder for ${title} on ${dateSlot} at ${hhmm} IST. ${echoMsg}`)
      .withShouldEndSession(true)
      .getResponse();
  }
};

const ListRemindersHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'ListRemindersIntent',
  async handle(h) {
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :p)',
        ExpressionAttributeValues: { ':hid': HOUSEHOLD_ID, ':p': 'REM#' }
      })
    );
    const active = (res.Items || []).filter((r) => r.status === 'ACTIVE').sort((a, b) => (a.target_epoch_ms || 0) - (b.target_epoch_ms || 0));
    if (active.length === 0) {
      return h.responseBuilder.speak('You have no upcoming household reminders.').withShouldEndSession(true).getResponse();
    }
    const lines = active.slice(0, 3).map((r) => `${r.title} on ${(r.target_datetime_ist || '').slice(0, 10)}`).join(', ');
    return h.responseBuilder.speak(`You have ${active.length} active reminder${active.length === 1 ? '' : 's'}: ${lines}.`).withShouldEndSession(true).getResponse();
  }
};

const CompleteReminderHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'CompleteReminderIntent',
  async handle(h) {
    const query = (Alexa.getSlotValue(h.requestEnvelope, 'title') || '').toLowerCase();
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :p)',
        ExpressionAttributeValues: { ':hid': HOUSEHOLD_ID, ':p': 'REM#' }
      })
    );
    const match = (res.Items || []).find((r) => r.status === 'ACTIVE' && (r.title || '').toLowerCase().includes(query));
    if (!match) {
      return h.responseBuilder.speak(`I couldn't find an active reminder matching ${query || 'that'}.`).withShouldEndSession(true).getResponse();
    }
    const nowMs = Date.now();
    const repeat = String(match.repeat || 'NONE').toUpperCase();
    if (repeat === 'NONE') {
      const doneItem = {
        ...match,
        status: 'DONE',
        completed_at: new Date(nowMs).toISOString(),
        stages: (match.stages || []).map((s) => ({ ...s, enabled: false })),
        updated_at: new Date(nowMs).toISOString()
      };
      await docClient.send(new PutCommand({ TableName: TABLE, Item: doneItem }));
      return h.responseBuilder.speak(`Marked ${match.title} done.`).withShouldEndSession(true).getResponse();
    }

    const anchorDay = match.anchor_day || extractIstParts(match.target_datetime_ist).day;
    const repeatMonths = match.repeat_months || [];
    let nextIso = advanceDateIst(match.target_datetime_ist, repeat, anchorDay, repeatMonths);
    while (Date.parse(nextIso) <= nowMs) nextIso = advanceDateIst(nextIso, repeat, anchorDay, repeatMonths);
    const rolled = {
      ...match,
      status: 'ACTIVE',
      target_datetime_ist: nextIso,
      target_epoch_ms: Date.parse(nextIso),
      stages: buildVoiceStages(match.title, nextIso, nowMs),
      updated_at: new Date(nowMs).toISOString()
    };
    await docClient.send(new PutCommand({ TableName: TABLE, Item: rolled }));
    return h.responseBuilder.speak(`Marked ${match.title} done! Next occurrence rolled forward to ${nextIso.slice(0, 10)}.`).withShouldEndSession(true).getResponse();
  }
};

const DeleteReminderHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'DeleteReminderIntent',
  async handle(h) {
    const query = (Alexa.getSlotValue(h.requestEnvelope, 'title') || '').toLowerCase();
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :p)',
        ExpressionAttributeValues: { ':hid': HOUSEHOLD_ID, ':p': 'REM#' }
      })
    );
    const match = (res.Items || []).find((r) => (r.title || '').toLowerCase().includes(query));
    if (!match) {
      return h.responseBuilder.speak(`I couldn't find a reminder matching ${query || 'that'}.`).withShouldEndSession(true).getResponse();
    }
    await docClient.send(new DeleteCommand({ TableName: TABLE, Key: { householdId: HOUSEHOLD_ID, sk: match.sk } }));
    return h.responseBuilder.speak(`Deleted the ${match.title} reminder.`).withShouldEndSession(true).getResponse();
  }
};

const SyncRemindersHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'SyncRemindersIntent',
  async handle(h) {
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :p)',
        ExpressionAttributeValues: { ':hid': HOUSEHOLD_ID, ':p': 'REM#' }
      })
    );
    let total = 0;
    for (const item of (res.Items || []).filter((r) => r.status === 'ACTIVE')) {
      const scheduled = await scheduleStagesOnEcho(h, item);
      if (scheduled > 0) {
        await docClient.send(new PutCommand({ TableName: TABLE, Item: item }));
        total += scheduled;
      }
    }
    return h.responseBuilder
      .speak(total > 0 ? `Synced ${total} new Echo household reminder${total === 1 ? '' : 's'}.` : 'All Echo reminders are already synced.')
      .withShouldEndSession(true)
      .getResponse();
  }
};

const HelpStopHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AMAZON.HelpIntent', 'AMAZON.StopIntent', 'AMAZON.CancelIntent', 'AMAZON.NavigateHomeIntent', 'AMAZON.FallbackIntent'].includes(
      Alexa.getIntentName(h.requestEnvelope)
    ),
  handle: (h) => {
    const intent = Alexa.getIntentName(h.requestEnvelope);
    if (['AMAZON.StopIntent', 'AMAZON.CancelIntent', 'AMAZON.NavigateHomeIntent'].includes(intent)) {
      return h.responseBuilder.speak('All set! Goodbye!').withShouldEndSession(true).getResponse();
    }
    return h.responseBuilder
      .speak('Say remind me to pay EB bill on the 15th at 10 AM, what reminders are coming up, mark EB bill done, or sync reminders.')
      .reprompt('What would you like to do?')
      .withShouldEndSession(false)
      .getResponse();
  }
};

const ErrorHandler = {
  canHandle: () => true,
  handle: (h, err) => {
    console.error(err);
    return h.responseBuilder.speak('Sorry, something went wrong. Please try again.').withShouldEndSession(true).getResponse();
  }
};

exports.handler = Alexa.SkillBuilders.custom()
  .withApiClient(new Alexa.DefaultApiClient())
  .addRequestHandlers(
    LaunchRequestHandler,
    SetReminderHandler,
    ListRemindersHandler,
    CompleteReminderHandler,
    DeleteReminderHandler,
    SyncRemindersHandler,
    HelpStopHandler
  )
  .addErrorHandlers(ErrorHandler)
  .lambda();
