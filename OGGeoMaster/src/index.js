const Alexa = require('ask-sdk-core');
const { DynamoDbPersistenceAdapter } = require('ask-sdk-dynamodb-persistence-adapter');
const { handleLaunch, startGame, handleAnswer, buildQuestionPrompt } = require('./engine');

async function getPersistent(handlerInput) {
  try {
    return (await handlerInput.attributesManager.getPersistentAttributes()) || {};
  } catch {
    return {};
  }
}

async function savePersistentIfNeeded(handlerInput, persistent, shouldSave) {
  if (!shouldSave) return;
  try {
    handlerInput.attributesManager.setPersistentAttributes(persistent);
    await handlerInput.attributesManager.savePersistentAttributes();
  } catch (err) {
    console.warn('Could not save persistent:', err.message);
  }
}

const LaunchRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
  async handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const persistent = await getPersistent(h);
    const res = handleLaunch(session, persistent);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const StartModeIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['QuickFlightIntent', 'FlipModeIntent', 'BluffBusterIntent', 'ContinentChallengeIntent', 'ReviseMissedIntent', 'RapidFireIntent', 'AMAZON.YesIntent'].includes(
      Alexa.getIntentName(h.requestEnvelope)
    ),
  async handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const persistent = await getPersistent(h);
    const intent = Alexa.getIntentName(h.requestEnvelope);

    if (intent === 'AMAZON.YesIntent' && session.active_mode === 'BLUFF_BUSTER') {
      const res = handleAnswer(session, 'true', persistent);
      await savePersistentIfNeeded(h, persistent, res.savePersistent);
      return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
    }

    let mode = 'QUICK_FLIGHT';
    let continent = null;
    if (intent === 'FlipModeIntent') mode = 'FLIP_MODE';
    else if (intent === 'BluffBusterIntent') mode = 'BLUFF_BUSTER';
    else if (intent === 'ReviseMissedIntent') mode = 'REVISE_MISSED';
    else if (intent === 'RapidFireIntent') mode = 'RAPID_FIRE';
    else if (intent === 'ContinentChallengeIntent') {
      mode = 'CONTINENT_CHALLENGE';
      continent = Alexa.getSlotValue(h.requestEnvelope, 'continent') || 'Asia';
    }

    const res = startGame(session, persistent, mode, continent);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const AnswerIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AnswerIntent', 'TrueFalseIntent', 'AMAZON.NoIntent'].includes(Alexa.getIntentName(h.requestEnvelope)),
  async handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const intent = Alexa.getIntentName(h.requestEnvelope);
    if (intent === 'AMAZON.NoIntent' && session.active_mode !== 'BLUFF_BUSTER') {
      return h.responseBuilder.speak('Safe travels, Captain! Goodbye!').withShouldEndSession(true).getResponse();
    }
    const persistent = await getPersistent(h);
    const spoken =
      intent === 'AMAZON.NoIntent'
        ? 'false'
        : Alexa.getSlotValue(h.requestEnvelope, 'tfAnswer') ||
          Alexa.getSlotValue(h.requestEnvelope, 'answer') ||
          Alexa.getSlotValue(h.requestEnvelope, 'city') ||
          Alexa.getSlotValue(h.requestEnvelope, 'country') ||
          '';
    const res = handleAnswer(session, spoken, persistent);
    await savePersistentIfNeeded(h, persistent, res.savePersistent);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const RepeatIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.RepeatIntent',
  handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const prompt = buildQuestionPrompt(session);
    return h.responseBuilder.speak(prompt).reprompt(prompt).withShouldEndSession(false).getResponse();
  }
};

const StopIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AMAZON.StopIntent', 'AMAZON.CancelIntent', 'AMAZON.NavigateHomeIntent'].includes(
      Alexa.getIntentName(h.requestEnvelope)
    ),
  handle: (h) => h.responseBuilder.speak('Safe travels, Captain! Goodbye!').withShouldEndSession(true).getResponse()
};

const ErrorHandler = {
  canHandle: () => true,
  handle: (h, err) => {
    console.error(err);
    return h.responseBuilder.speak('Turbulence! Can you say that again?').reprompt('Can you say that again?').getResponse();
  }
};

const skillBuilder = Alexa.SkillBuilders.custom()
  .addRequestHandlers(LaunchRequestHandler, StartModeIntentHandler, AnswerIntentHandler, RepeatIntentHandler, StopIntentHandler)
  .addErrorHandlers(ErrorHandler);

if (process.env.DYNAMODB_PERSISTENCE_TABLE_NAME) {
  skillBuilder.withPersistenceAdapter(
    new DynamoDbPersistenceAdapter({ tableName: process.env.DYNAMODB_PERSISTENCE_TABLE_NAME, createTable: false })
  );
}

exports.handler = skillBuilder.lambda();
