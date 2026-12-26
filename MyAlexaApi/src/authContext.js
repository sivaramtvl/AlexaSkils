const { GetCommand } = require('@aws-sdk/lib-dynamodb');
const { docClient } = require('./db');

const CONFIG_TABLE = process.env.MYALEXA_CONFIG_TABLE || 'MyAlexaConfig';

async function resolveAuthContext(event, db = docClient) {
  const sub = event?.requestContext?.authorizer?.jwt?.claims?.sub;
  if (!sub) {
    const err = new Error('Unauthorized');
    err.statusCode = 401;
    throw err;
  }

  const res = await db.send(
    new GetCommand({
      TableName: CONFIG_TABLE,
      Key: { pk: `USER#${sub}` }
    })
  );

  if (!res.Item) {
    const err = new Error('Forbidden: user not mapped in MyAlexaConfig');
    err.statusCode = 403;
    throw err;
  }

  return {
    sub,
    householdId: res.Item.householdId || 'home',
    alexaUserId: res.Item.alexa_user_id || null,
    role: res.Item.role || 'member'
  };
}

module.exports = { resolveAuthContext };
