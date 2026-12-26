const Alexa = require('ask-sdk-core');
const { DynamoDbPersistenceAdapter } = require('ask-sdk-dynamodb-persistence-adapter');
const { handleLaunch, startMagicDoors, startTestMode, startRevisionMode, handleRevisionNext, requestResetProgress, confirmResetProgress, handleRepeat, handleAnswer, handleExplainAppreciation } = require('./engine');

async function getPersistent(handlerInput) {
  try {
    const raw = (await handlerInput.attributesManager.getPersistentAttributes()) || {};
    const session = handlerInput.attributesManager.getSessionAttributes();
    if (session.active_profile === 'admin') {
      if (!raw.profiles) raw.profiles = {};
      if (!raw.profiles.admin) raw.profiles.admin = {};
      return raw.profiles.admin;
    }
    return raw;
  } catch {
    return {};
  }
}

async function savePersistentIfNeeded(handlerInput, persistentAttributes, shouldSave) {
  if (!shouldSave) return;
  try {
    const session = handlerInput.attributesManager.getSessionAttributes();
    if (session.active_profile === 'admin') {
      const raw = (await handlerInput.attributesManager.getPersistentAttributes()) || {};
      if (!raw.profiles) raw.profiles = {};
      raw.profiles.admin = persistentAttributes;
      handlerInput.attributesManager.setPersistentAttributes(raw);
    } else {
      handlerInput.attributesManager.setPersistentAttributes(persistentAttributes);
    }
    await handlerInput.attributesManager.savePersistentAttributes();
  } catch (err) {
    console.warn('Could not save persistent attributes:', err.message);
  }
}

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === 'LaunchRequest';
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const result = handleLaunch(sessionAttributes, persistentAttributes);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const SwitchProfileIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'SwitchProfileIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    const profileSlot = (Alexa.getSlotValue(handlerInput.requestEnvelope, 'profile') || 'admin').toLowerCase();
    sessionAttributes.active_profile = profileSlot.includes('default') || profileSlot.includes('kid') ? 'default' : 'admin';
    const persistentAttributes = await getPersistent(handlerInput);
    const result = handleLaunch(sessionAttributes, persistentAttributes);
    const label = sessionAttributes.active_profile === 'admin' ? 'Admin profile active! ' : 'Default profile active! ';
    return handlerInput.responseBuilder
      .speak(`${label}${result.speech}`)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const PlayMagicDoorsIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'PlayMagicDoorsIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const result = startMagicDoors(sessionAttributes, persistentAttributes);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const PlayTestModeIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'PlayTestModeIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const result = startTestMode(sessionAttributes, persistentAttributes);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const PlayRevisionModeIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'PlayRevisionModeIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    const persistentAttributes = await getPersistent(handlerInput);
    const level = Alexa.getSlotValue(handlerInput.requestEnvelope, 'level');
    const scopeSlot = Alexa.getSlot(handlerInput.requestEnvelope, 'scope');
    const resolvedScope =
      scopeSlot && scopeSlot.resolutions && scopeSlot.resolutions.resolutionsPerAuthority &&
      scopeSlot.resolutions.resolutionsPerAuthority[0] && scopeSlot.resolutions.resolutionsPerAuthority[0].values &&
      scopeSlot.resolutions.resolutionsPerAuthority[0].values[0] && scopeSlot.resolutions.resolutionsPerAuthority[0].values[0].value &&
      scopeSlot.resolutions.resolutionsPerAuthority[0].values[0].value.name;
    const scope = resolvedScope || Alexa.getSlotValue(handlerInput.requestEnvelope, 'scope');
    const result = startRevisionMode(sessionAttributes, persistentAttributes, level, scope);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const NextIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.NextIntent'
    );
  },
  handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    const result = handleRevisionNext(sessionAttributes);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const ResetProgressIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'ResetProgressIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    const persistentAttributes = await getPersistent(handlerInput);
    const level = Alexa.getSlotValue(handlerInput.requestEnvelope, 'level');
    const shortNum = Alexa.getSlotValue(handlerInput.requestEnvelope, 'short');
    const sceneNum = Alexa.getSlotValue(handlerInput.requestEnvelope, 'scene');
    const result = requestResetProgress(sessionAttributes, persistentAttributes, level, shortNum, sceneNum);
    await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const AnswerIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AnswerIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const spoken =
      Alexa.getSlotValue(handlerInput.requestEnvelope, 'hindiWord') ||
      Alexa.getSlotValue(handlerInput.requestEnvelope, 'word') ||
      '';
    const result = handleAnswer(sessionAttributes, spoken, persistentAttributes);
    await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const ExplainAppreciationIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'ExplainAppreciationIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const result = handleExplainAppreciation(sessionAttributes, persistentAttributes);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const YesIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.YesIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const result = startMagicDoors(sessionAttributes, persistentAttributes);
    await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const RepeatIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.RepeatIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const result = handleRepeat(sessionAttributes, persistentAttributes);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const FallbackIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.FallbackIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    if (sessionAttributes.active_mode === 'REVISION_PLAYING') {
      const result = handleRevisionNext(sessionAttributes);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const persistentAttributes = await getPersistent(handlerInput);
    if (sessionAttributes.active_mode === 'CONFIRM_RESET') {
      const result = confirmResetProgress(sessionAttributes, persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    const result = handleAnswer(sessionAttributes, '', persistentAttributes);
    await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
    return handlerInput.responseBuilder
      .speak(result.speech)
      .reprompt(result.reprompt)
      .withShouldEndSession(result.shouldEndSession)
      .getResponse();
  }
};

const NoIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.NoIntent'
    );
  },
  async handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    const active = sessionAttributes.active_mode;
    if (active === 'CONFIRM_RESET') {
      delete sessionAttributes.pending_reset;
      sessionAttributes.active_mode = 'MODE_SELECT';
      return handlerInput.responseBuilder
        .speak('Okay, keeping your current progress! Say Play Magic Doors to continue, or Exit.')
        .reprompt('Say Play Magic Doors or Exit.')
        .withShouldEndSession(false)
        .getResponse();
    }
    if (
      active === 'MAGIC_DOORS_TEACH' ||
      active === 'MAGIC_DOORS_RECALL' ||
      active === 'BOSS_QUIZ' ||
      active === 'TEST_MODE'
    ) {
      const persistentAttributes = await getPersistent(handlerInput);
      const result = handleAnswer(sessionAttributes, 'nahi', persistentAttributes);
      await savePersistentIfNeeded(handlerInput, persistentAttributes, result.savePersistent);
      return handlerInput.responseBuilder
        .speak(result.speech)
        .reprompt(result.reprompt)
        .withShouldEndSession(result.shouldEndSession)
        .getResponse();
    }
    return handlerInput.responseBuilder
      .speak('Goodbye from OG HindiMaster! See you tomorrow!')
      .withShouldEndSession(true)
      .getResponse();
  }
};

const HelpIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.HelpIntent'
    );
  },
  handle(handlerInput) {
    const speech =
      'In OG HindiMaster, your parrot whispers a Hindi magic word to unlock each obstacle. Say Play Magic Doors to begin!';
    return handlerInput.responseBuilder
      .speak(speech)
      .reprompt('Say Play Magic Doors to begin!')
      .getResponse();
  }
};

const CancelAndStopIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      (Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.CancelIntent' ||
        Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.StopIntent' ||
        Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.NavigateHomeIntent')
    );
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak('Goodbye from OG HindiMaster! See you tomorrow!')
      .withShouldEndSession(true)
      .getResponse();
  }
};

const SessionEndedRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === 'SessionEndedRequest';
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder.getResponse();
  }
};

const ErrorHandler = {
  canHandle() {
    return true;
  },
  handle(handlerInput, error) {
    console.error('Error handled:', error);
    return handlerInput.responseBuilder
      .speak('Oops, my parrot got confused. Can you say that again?')
      .reprompt('Can you say that again?')
      .getResponse();
  }
};

const skillBuilder = Alexa.SkillBuilders.custom().addRequestHandlers(
  LaunchRequestHandler,
  SwitchProfileIntentHandler,
  PlayMagicDoorsIntentHandler,
  PlayTestModeIntentHandler,
  PlayRevisionModeIntentHandler,
  NextIntentHandler,
  ResetProgressIntentHandler,
  AnswerIntentHandler,
  ExplainAppreciationIntentHandler,
  YesIntentHandler,
  NoIntentHandler,
  RepeatIntentHandler,
  FallbackIntentHandler,
  HelpIntentHandler,
  CancelAndStopIntentHandler,
  SessionEndedRequestHandler
).addErrorHandlers(ErrorHandler);

if (process.env.DYNAMODB_PERSISTENCE_TABLE_NAME) {
  skillBuilder.withPersistenceAdapter(
    new DynamoDbPersistenceAdapter({
      tableName: process.env.DYNAMODB_PERSISTENCE_TABLE_NAME,
      createTable: false
    })
  );
}

exports.handler = skillBuilder.lambda();
