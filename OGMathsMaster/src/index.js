const Alexa = require('ask-sdk-core');
const { DynamoDbPersistenceAdapter } = require('ask-sdk-dynamodb-persistence-adapter');
const {
  handleLaunch,
  setLevel,
  startSprint,
  startMarathon,
  handleRepeat,
  handleWait,
  handleAnswer,
  getCurrentPrompt,
  thinkingReprompt
} = require('./engine');

function getResolvedSlotValue(requestEnvelope, slotName) {
  const slot = requestEnvelope?.request?.intent?.slots?.[slotName];
  const resolved = slot?.resolutions?.resolutionsPerAuthority?.[0]?.values?.[0]?.value?.name;
  return resolved || Alexa.getSlotValue(requestEnvelope, slotName) || '';
}

async function getPersistent(h) {
  try {
    return (await h.attributesManager.getPersistentAttributes()) || {};
  } catch {
    return {};
  }
}

async function saveIfNeeded(h, persistent, shouldSave) {
  if (!shouldSave) return;
  try {
    h.attributesManager.setPersistentAttributes(persistent);
    await h.attributesManager.savePersistentAttributes();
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
    ['PlaySpeedMathIntent', 'PlayMoneyModeIntent', 'PlayBluffBusterIntent', 'PlayMarathonIntent'].includes(
      Alexa.getIntentName(h.requestEnvelope)
    ),
  async handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const persistent = await getPersistent(h);
    const intent = Alexa.getIntentName(h.requestEnvelope);
    if (intent === 'PlayMarathonIntent') {
      const res = startMarathon(session, persistent);
      return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
    }
    const mode =
      intent === 'PlayMoneyModeIntent'
        ? 'MONEY_CHANGE'
        : intent === 'PlayBluffBusterIntent'
        ? 'BLUFF_BUSTER'
        : 'SPEED_ARITHMETIC';
    const res = startSprint(session, persistent, mode);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const SetLevelIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'SetLevelIntent',
  async handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const persistent = await getPersistent(h);
    const lvl = Alexa.getSlotValue(h.requestEnvelope, 'level');
    const res = setLevel(session, persistent, lvl);
    await saveIfNeeded(h, persistent, res.savePersistent);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const YesNoIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AMAZON.YesIntent', 'AMAZON.NoIntent'].includes(Alexa.getIntentName(h.requestEnvelope)),
  async handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const persistent = await getPersistent(h);
    const isYes = Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.YesIntent';
    const currentQ = (session.questions || [])[session.q_index || 0];

    if (session.active_mode === 'BLUFF_BUSTER' && currentQ && currentQ.kind === 'TRUE_FALSE') {
      const res = handleAnswer(session, isYes, persistent);
      await saveIfNeeded(h, persistent, res.savePersistent);
      return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
    }

    if (isYes) {
      const res = startSprint(session, persistent, persistent.last_mode || 'SPEED_ARITHMETIC');
      return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
    }

    return h.responseBuilder.speak('Great job today, Champ! Goodbye!').withShouldEndSession(true).getResponse();
  }
};

const AnswerIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AnswerNumberIntent', 'TrueFalseIntent'].includes(Alexa.getIntentName(h.requestEnvelope)),
  async handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const persistent = await getPersistent(h);
    const intent = Alexa.getIntentName(h.requestEnvelope);
    const currentQ = (session.questions || [])[session.q_index || 0];
    if (
      intent === 'TrueFalseIntent' &&
      ['SPEED_ARITHMETIC', 'MONEY_CHANGE', 'BLUFF_BUSTER'].includes(session.active_mode) &&
      currentQ &&
      currentQ.kind !== 'TRUE_FALSE'
    ) {
      const prompt = getCurrentPrompt(session);
      return h.responseBuilder
        .speak(`Please say a number for this one! ${prompt}`)
        .reprompt(thinkingReprompt(prompt))
        .withShouldEndSession(false)
        .getResponse();
    }
    const input =
      intent === 'AnswerNumberIntent'
        ? Alexa.getSlotValue(h.requestEnvelope, 'number')
        : getResolvedSlotValue(h.requestEnvelope, 'tfAnswer');
    const res = handleAnswer(session, input, persistent);
    await saveIfNeeded(h, persistent, res.savePersistent);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const FallbackIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.FallbackIntent',
  handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const active = ['SPEED_ARITHMETIC', 'MONEY_CHANGE', 'BLUFF_BUSTER', 'ADDITION_MARATHON'].includes(
      session.active_mode
    );
    if (active) {
      const prompt = getCurrentPrompt(session);
      const currentQ = (session.questions || [])[session.q_index || 0];
      const hint =
        session.active_mode === 'BLUFF_BUSTER' && currentQ && currentQ.kind === 'TRUE_FALSE'
          ? `I didn't quite catch that — say True or False, or Yes or No. ${prompt}`
          : `I didn't catch that — ${prompt}`;
      return h.responseBuilder
        .speak(hint)
        .reprompt(thinkingReprompt(prompt))
        .withShouldEndSession(false)
        .getResponse();
    }
    return h.responseBuilder
      .speak('I missed that, Champ! Say Speed Math, Money, Bluff Buster, or Marathon.')
      .reprompt('Say Speed Math, Money, Bluff Buster, or Marathon.')
      .withShouldEndSession(false)
      .getResponse();
  }
};

const WaitIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'WaitIntent',
  handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const res = handleWait(session);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const RepeatIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.RepeatIntent',
  handle(h) {
    const session = h.attributesManager.getSessionAttributes();
    const res = handleRepeat(session);
    return h.responseBuilder.speak(res.speech).reprompt(res.reprompt).withShouldEndSession(res.shouldEndSession).getResponse();
  }
};

const HelpIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.HelpIntent',
  handle: (h) =>
    h.responseBuilder
      .speak('In OG MathsMaster, you can play Speed Math, Money Mode, or Bluff Buster! Which one do you want?')
      .reprompt('Say Speed Math, Money, or Bluff Buster.')
      .getResponse()
};

const StopIntentHandler = {
  canHandle: (h) =>
    Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' &&
    ['AMAZON.StopIntent', 'AMAZON.CancelIntent', 'AMAZON.NavigateHomeIntent'].includes(
      Alexa.getIntentName(h.requestEnvelope)
    ),
  handle: (h) => h.responseBuilder.speak('Great job today, Champ! Goodbye!').withShouldEndSession(true).getResponse()
};

const ErrorHandler = {
  canHandle: () => true,
  handle: (h, err) => {
    console.error(err);
    return h.responseBuilder.speak('Oops, I missed that! Can you say your answer again?').reprompt('Say your answer again.').getResponse();
  }
};

const skillBuilder = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    StartModeIntentHandler,
    SetLevelIntentHandler,
    YesNoIntentHandler,
    WaitIntentHandler,
    AnswerIntentHandler,
    FallbackIntentHandler,
    RepeatIntentHandler,
    HelpIntentHandler,
    StopIntentHandler
  )
  .addErrorHandlers(ErrorHandler);

if (process.env.DYNAMODB_PERSISTENCE_TABLE_NAME) {
  skillBuilder.withPersistenceAdapter(
    new DynamoDbPersistenceAdapter({ tableName: process.env.DYNAMODB_PERSISTENCE_TABLE_NAME, createTable: false })
  );
}

exports.handler = skillBuilder.lambda();
