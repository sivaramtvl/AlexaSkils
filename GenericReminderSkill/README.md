# GenericReminderSkill ("my household reminder")

Standalone Alexa skill (`en-IN`) for domain-agnostic household reminders (**Bills**, **Deadlines**, **Errands**, **Custom**), strictly isolated from the frozen **IRCTC Train Booking Reminders** feature.

## Isolation Boundary
- **DynamoDB Table:** `HouseholdReminders` (`PK: householdId`, `SK: REM#<id>`)
- **REST API:** `MyAlexaApi` `/v1/reminders` (leaves `/v1/trains` untouched)
- **Invocation Name:** `"my household reminder"`
- **Android IDs:** `spv_generic_alerts`, `NOTIF_ID = 4301`, `FG_NOTIF_ID = 4302`, `PendingIntent` range `20000–29999`, `scheduled_generic_alarms_json`, `active_generic_snooze_id`

## CloudShell Setup & Deploy (`us-east-1`)

### 1. Create DynamoDB Table
```bash
aws dynamodb create-table --table-name HouseholdReminders \
  --attribute-definitions AttributeName=householdId,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=householdId,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST --region us-east-1
```

### 2. IAM Policy Check
Ensure `OGHindiMasterLambdaRole` grants `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `Query`, and `DeleteItem` on `arn:aws:dynamodb:us-east-1:<ACCOUNT_ID>:table/HouseholdReminders`.

### 3. Bundle & Create Lambda (`nodejs22.x`)
```bash
# Bundle node_modules in CloudShell (never on local macOS Node v26)
rm -rf /tmp/genrem && mkdir -p /tmp/genrem
unzip -qo ~/generic_reminder_skill.zip -d /tmp/genrem
(cd /tmp/genrem && npm install --omit=dev && zip -qr ~/generic_reminder_skill_full.zip package.json node_modules src)
aws lambda create-function --function-name GenericReminderSkill \
  --runtime nodejs22.x \
  --handler src/index.handler \
  --role arn:aws:iam::<ACCOUNT_ID>:role/OGHindiMasterLambdaRole \
  --environment "Variables={REMINDERS_TABLE=HouseholdReminders,HOUSEHOLD_ID=home}" \
  --timeout 15 --memory-size 256 \
  --zip-file fileb://$HOME/generic_reminder_skill_full.zip --region us-east-1
```

### 4. Alexa Developer Console (`en-IN`)
1. Create a Custom skill (**Provision your own**) and upload [interactionModel.json](file:///Users/siva/Documents/Programs/AlexaSkils/GenericReminderSkill/alexa/interactionModel.json).
2. Enable **Reminders** (`alexa::alerts:reminders:skill:readwrite`) under **Build → Permissions**.
3. Point the endpoint to `GenericReminderSkill` and grant Reminders permission once inside the Alexa app.
