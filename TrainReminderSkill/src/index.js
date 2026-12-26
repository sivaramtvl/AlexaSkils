const Alexa = require('ask-sdk-core');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, QueryCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');
const { computeBookingWindow, buildStages, buildCalloutText } = require('./trainMath');

const TABLE = process.env.TRAINS_TABLE || 'TrainReminders';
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
  let permissionMissing = false;
  for (const [stageKey, st] of Object.entries(item.stages || {})) {
    if (!st.enabled || st.alexa_alert_token) continue;
    const token = await scheduleAlexaReminder(
      handlerInput,
      st.at,
      buildCalloutText(item.label, item.booking_type, stageKey, item.train_no)
    );
    if (token) {
      st.alexa_alert_token = token;
      scheduled += 1;
    } else {
      permissionMissing = true;
    }
  }
  return { scheduled, permissionMissing };
}

const LaunchRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
  handle: (h) =>
    h.responseBuilder
      .speak('Welcome to My Train Reminder! Say set a normal booking, set Tatkal AC, what bookings are coming up, or sync reminders.')
      .reprompt('What would you like to schedule?')
      .withShouldEndSession(false)
      .getResponse()
};

const CreateBookingHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['SetNormalBookingIntent', 'SetTatkalIntent'].includes(Alexa.getIntentName(h.requestEnvelope)),
  async handle(h) {
    const intent = Alexa.getIntentName(h.requestEnvelope);
    const travelDate = Alexa.getSlotValue(h.requestEnvelope, 'travelDate');
    if (!travelDate || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
      return h.responseBuilder.speak('Please tell me a full journey date, like March 15th.').reprompt('Which journey date?').getResponse();
    }
    const route = Alexa.getSlotValue(h.requestEnvelope, 'route') || 'Train Ticket';
    const coach = (Alexa.getSlotValue(h.requestEnvelope, 'coachType') || 'AC').toUpperCase();
    const bookingType = intent === 'SetTatkalIntent' ? (coach.includes('NON') ? 'TATKAL_NON_AC' : 'TATKAL_AC') : 'NORMAL';

    const win = computeBookingWindow({ booking_type: bookingType, travel_date: travelDate });
    const stages = buildStages(win.booking_epoch_ms);
    const id = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const item = {
      householdId: HOUSEHOLD_ID,
      sk: `REM#${id}`,
      id,
      label: route,
      train_no: '',
      booking_type: win.booking_type,
      input_mode: 'TRAVEL_DATE',
      travel_date: travelDate,
      origin_offset_days: 0,
      stage1_mode: 'DAY_BEFORE_9AM',
      booking_datetime_ist: win.booking_datetime_ist,
      booking_epoch_ms: win.booking_epoch_ms,
      stages,
      status: 'ACTIVE',
      source: 'alexa',
      updated_at: new Date().toISOString()
    };

    const { scheduled } = await scheduleStagesOnEcho(h, item);
    await docClient.send(new PutCommand({ TableName: TABLE, Item: item }));

    const timeLabel = bookingType === 'TATKAL_AC' ? '10 AM' : bookingType === 'TATKAL_NON_AC' ? '11 AM' : '8 AM';
    const echoMsg = scheduled > 0 ? `I've set ${scheduled} Echo reminder${scheduled === 1 ? '' : 's'}.` : 'Saved to SPV Alexa! Grant Reminders permission in the Alexa app for Echo alerts.';
    return h.responseBuilder
      .speak(`Done! ${route} booking opens on ${win.booking_date} at ${timeLabel}. ${echoMsg}`)
      .withShouldEndSession(true)
      .getResponse();
  }
};

const ListBookingsHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'ListBookingsIntent',
  async handle(h) {
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :p)',
        ExpressionAttributeValues: { ':hid': HOUSEHOLD_ID, ':p': 'REM#' }
      })
    );
    const active = (res.Items || []).filter((r) => r.status === 'ACTIVE').sort((a, b) => a.booking_epoch_ms - b.booking_epoch_ms);
    if (active.length === 0) {
      return h.responseBuilder.speak('You have no upcoming train reminders.').withShouldEndSession(true).getResponse();
    }
    const lines = active.slice(0, 3).map((r) => `${r.label} on ${r.booking_datetime_ist.slice(0, 10)}`).join(', ');
    return h.responseBuilder.speak(`You have ${active.length} active reminder${active.length === 1 ? '' : 's'}: ${lines}.`).withShouldEndSession(true).getResponse();
  }
};

const CancelBookingHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'CancelBookingIntent',
  async handle(h) {
    const route = (Alexa.getSlotValue(h.requestEnvelope, 'route') || '').toLowerCase();
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: 'householdId = :hid AND begins_with(sk, :p)',
        ExpressionAttributeValues: { ':hid': HOUSEHOLD_ID, ':p': 'REM#' }
      })
    );
    const match = (res.Items || []).find((r) => r.status === 'ACTIVE' && (r.label || '').toLowerCase().includes(route));
    if (!match) {
      return h.responseBuilder.speak(`I couldn't find an active reminder matching ${route || 'that'}.`).withShouldEndSession(true).getResponse();
    }
    await docClient.send(new DeleteCommand({ TableName: TABLE, Key: { householdId: HOUSEHOLD_ID, sk: match.sk } }));
    return h.responseBuilder.speak(`Deleted the ${match.label} reminder.`).withShouldEndSession(true).getResponse();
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
      const { scheduled } = await scheduleStagesOnEcho(h, item);
      if (scheduled > 0) {
        await docClient.send(new PutCommand({ TableName: TABLE, Item: item }));
        total += scheduled;
      }
    }
    return h.responseBuilder
      .speak(total > 0 ? `Synced ${total} new Echo reminder${total === 1 ? '' : 's'} from SPV Alexa.` : 'All active reminders are already synced.')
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
      return h.responseBuilder.speak('Safe travels! Goodbye!').withShouldEndSession(true).getResponse();
    }
    return h.responseBuilder
      .speak('Say set a normal booking for March 15th, set Tatkal AC for tomorrow, what bookings are coming up, or sync reminders.')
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
    CreateBookingHandler,
    ListBookingsHandler,
    CancelBookingHandler,
    SyncRemindersHandler,
    HelpStopHandler
  )
  .addErrorHandlers(ErrorHandler)
  .lambda();
