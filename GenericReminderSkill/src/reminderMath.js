function pad2(n) {
  return String(n).padStart(2, '0');
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysInMonth(year, month1Based) {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function extractIstParts(isoIst) {
  const m = String(isoIst).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) throw new Error(`Invalid IST ISO: ${isoIst}`);
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hh: Number(m[4]),
    mm: Number(m[5]),
    ss: Number(m[6] || 0)
  };
}

function sanitizeRepeatMonths(months, repeat, fallbackMonth = 1) {
  const rep = String(repeat || 'NONE').toUpperCase();
  if (rep === 'EVEN_MONTHS') return [2, 4, 6, 8, 10, 12];
  if (rep === 'ODD_MONTHS') return [1, 3, 5, 7, 9, 11];
  if (rep === 'CUSTOM_MONTHS') {
    const clean = Array.from(
      new Set(
        (Array.isArray(months) ? months : [])
          .map((m) => Number(m))
          .filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
      )
    ).sort((a, b) => a - b);
    return clean.length > 0 ? clean : [Math.min(12, Math.max(1, Number(fallbackMonth) || 1))];
  }
  return [];
}

function advanceDateIst(isoIst, repeat = 'NONE', anchorDay = null, repeatMonths = []) {
  const rep = String(repeat || 'NONE').toUpperCase();
  if (rep === 'NONE') return isoIst;
  const p = extractIstParts(isoIst);
  const timePart = `${pad2(p.hh)}:${pad2(p.mm)}:${pad2(p.ss)}+05:30`;
  const datePart = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;

  if (rep === 'DAILY') return `${addDays(datePart, 1)}T${timePart}`;
  if (rep === 'WEEKLY') return `${addDays(datePart, 7)}T${timePart}`;
  if (rep === 'MONTHLY' || rep === 'EVEN_MONTHS' || rep === 'ODD_MONTHS' || rep === 'CUSTOM_MONTHS') {
    const targetAnchor = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : p.day;
    const months = rep === 'MONTHLY'
      ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
      : sanitizeRepeatMonths(repeatMonths, rep, p.month);
    const nextInYear = months.find((m) => m > p.month);
    const nextYear = nextInYear !== undefined ? p.year : p.year + 1;
    const nextMonth = nextInYear !== undefined ? nextInYear : months[0];
    const clampedDay = Math.min(targetAnchor, daysInMonth(nextYear, nextMonth));
    return `${nextYear}-${pad2(nextMonth)}-${pad2(clampedDay)}T${timePart}`;
  }
  return isoIst;
}

function toIstIso(epochMs) {
  return `${new Date(epochMs + 5.5 * 3600 * 1000).toISOString().slice(0, 19)}+05:30`;
}

function buildEchoCallout(title, category, stageLabel, actionLabel = '') {
  const catText = category === 'BILL' ? 'bill payment reminder' : category === 'DEADLINE' ? 'critical deadline' : category === 'ERRAND' ? 'household errand' : 'household reminder';
  const cta = actionLabel ? ` Open ${actionLabel} right after this alert.` : '';
  return `Household ${catText}! Your reminder for ${title} is coming up: ${stageLabel}. Please check the details in SPV Alexa and take care of it on time.${cta} Repeating: ${title}, ${stageLabel}. Please do not miss this reminder!`;
}

function buildVoiceStages(title, targetIsoIst, nowMs = Date.now()) {
  const epochMs = Date.parse(targetIsoIst);
  const isPast = epochMs <= nowMs;
  const label = 'At reminder time';
  return [
    {
      key: 'at_time',
      label,
      at: targetIsoIst,
      epoch_ms: epochMs,
      delivery: 'NOTIF',
      color: '#10B981',
      echo_callout: true,
      echo_text: buildEchoCallout(title, 'CUSTOM', label),
      alexa_alert_token: null,
      enabled: !isPast,
      requested_enabled: true,
      skipped: isPast
    }
  ];
}

module.exports = {
  addDays,
  extractIstParts,
  advanceDateIst,
  toIstIso,
  buildEchoCallout,
  buildVoiceStages
};
