function pad2(n) {
  return String(n).padStart(2, '0');
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function buildIsoIST(dateStr, hh, mm) {
  return `${dateStr}T${pad2(hh)}:${pad2(mm)}:00+05:30`;
}

function computeBookingWindow({ booking_type, travel_date, origin_offset_days = 0, arp_days = 60 }) {
  const type = String(booking_type || 'NORMAL').toUpperCase();
  const offset = Number(origin_offset_days) || 0;
  let bookingDate;
  let hh = 8;
  if (type === 'TATKAL_AC') {
    bookingDate = addDays(travel_date, -1 + offset);
    hh = 10;
  } else if (type === 'TATKAL_NON_AC') {
    bookingDate = addDays(travel_date, -1 + offset);
    hh = 11;
  } else {
    bookingDate = addDays(travel_date, -arp_days);
    hh = 8;
  }
  const iso = buildIsoIST(bookingDate, hh, 0);
  return {
    booking_type: ['TATKAL_AC', 'TATKAL_NON_AC'].includes(type) ? type : 'NORMAL',
    booking_date: bookingDate,
    booking_datetime_ist: iso,
    booking_epoch_ms: Date.parse(iso)
  };
}

function buildStages(bookingEpochMs, nowMs = Date.now(), stage1Mode = 'DAY_BEFORE_9AM') {
  const bDate = new Date(bookingEpochMs + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const prevDate = addDays(bDate, -1);
  const stage1Iso = stage1Mode === 'EVENING_8PM' ? buildIsoIST(prevDate, 20, 0) : buildIsoIST(prevDate, 9, 0);
  const stage1Ms = Date.parse(stage1Iso);
  const toIstIso = (ms) => `${new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 19)}+05:30`;
  const s2Ms = bookingEpochMs - 30 * 60 * 1000;
  const s3Ms = bookingEpochMs - 5 * 60 * 1000;

  const mk = (iso, ms) => ({
    enabled: ms > nowMs,
    requested_enabled: true,
    skipped: ms <= nowMs,
    at: iso,
    epoch_ms: ms,
    alexa_alert_token: null
  });

  return {
    day_before_9am: mk(stage1Iso, stage1Ms),
    minus_30m: mk(toIstIso(s2Ms), s2Ms),
    minus_5m: mk(toIstIso(s3Ms), s3Ms)
  };
}

function buildCalloutText(label, bookingType, stageKey, trainNo = '') {
  const typeText = bookingType === 'TATKAL_AC' ? 'Tatkal AC at 10 AM' : bookingType === 'TATKAL_NON_AC' ? 'Tatkal Non-AC at 11 AM' : 'normal ticket booking at 8 AM';
  const trainPart = trainNo ? ` for train number ${trainNo}` : '';
  if (stageKey === 'minus_5m') {
    return `Train booking alert! Your ${label} ${typeText}${trainPart} opens in 5 minutes. Please open IRCTC, log in now, select your coach and seat preference, and keep your UPI app and master passenger list ready. Repeating: ${label}${trainPart} ${typeText} opens in 5 minutes!`;
  }
  if (stageKey === 'minus_30m') {
    return `Train booking reminder! Your ${label} ${typeText}${trainPart} opens in 30 minutes. Please check your IRCTC login, confirm your coach and berth preference, verify the master passenger list, and check your internet connection and UPI balance. Repeating: ${label}${trainPart} booking opens in 30 minutes.`;
  }
  return `Heads up! Tomorrow is your ${label} ${typeText}${trainPart} booking day. Please confirm your train number, coach preference, passenger list, and UPI balance tonight so you are ready when the window opens.`;
}

module.exports = { computeBookingWindow, buildStages, buildCalloutText, addDays };
