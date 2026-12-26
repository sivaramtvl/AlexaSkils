const Alexa = require('ask-sdk-core');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand } = require('@aws-sdk/lib-dynamodb');

const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'us-east-1' }));
const MILK_TABLE = process.env.MILK_TABLE || 'MilkTracker';
const HOUSEHOLD_ID = 'home';

function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

const LaunchRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
  handle: (h) =>
    h.responseBuilder
      .speak('Welcome to My Milk Tracker! Say log 1 packet today, or no milk today.')
      .reprompt('Say log 1 packet today, or no milk today.')
      .getResponse()
};

const LogMilkIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'LogMilkIntent',
  async handle(h) {
    const rawPackets = Alexa.getSlotValue(h.requestEnvelope, 'packets');
    const packets = rawPackets !== undefined ? parseInt(rawPackets, 10) : 0;
    const dateStr = Alexa.getSlotValue(h.requestEnvelope, 'date') || todayIST();

    const cfgRes = await docClient.send(
      new GetCommand({ TableName: MILK_TABLE, Key: { householdId: HOUSEHOLD_ID, sk: 'CONFIG' } })
    );
    const price = cfgRes.Item?.default_price_per_packet || 30;

    await docClient.send(
      new PutCommand({
        TableName: MILK_TABLE,
        Item: {
          householdId: HOUSEHOLD_ID,
          sk: `DATE#${dateStr}`,
          packets,
          price_at_date: price,
          source: 'alexa',
          updated_at: new Date().toISOString()
        }
      })
    );

    return h.responseBuilder
      .speak(`Logged ${packets} ${packets === 1 ? 'packet' : 'packets'} for ${dateStr}.`)
      .withShouldEndSession(true)
      .getResponse();
  }
};

const StopIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AMAZON.StopIntent', 'AMAZON.CancelIntent'].includes(Alexa.getIntentName(h.requestEnvelope)),
  handle: (h) => h.responseBuilder.speak('Goodbye!').withShouldEndSession(true).getResponse()
};

exports.handler = Alexa.SkillBuilders.custom()
  .addRequestHandlers(LaunchRequestHandler, LogMilkIntentHandler, StopIntentHandler)
  .lambda();
