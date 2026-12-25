/**
 * Wall-clock helpers shared by the scheduling engine and the DeepSeek calendar.
 * No Cordis or Node APIs: safe to import from tests and other pure modules.
 */

export const DEFAULT_TIME_ZONE = 'Asia/Shanghai'

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const FORMATTERS = new Map()

function formatterFor(timeZone) {
  const key = String(timeZone)
  let formatter = FORMATTERS.get(key)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: key,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    FORMATTERS.set(key, formatter)
  }
  return formatter
}

/** Weekday index and wall-clock parts for one instant in an IANA time zone. */
export function localParts(nowMs, timeZone = DEFAULT_TIME_ZONE) {
  let formatter
  try {
    formatter = formatterFor(timeZone)
  } catch {
    // Keep callers deterministic even when a lower-level helper is handed a
    // malformed zone directly. Schedule normalization rejects and reports bad
    // zones before they reach matching.
    formatter = formatterFor(DEFAULT_TIME_ZONE)
  }
  const parts = formatter.formatToParts(new Date(nowMs))
  const map = {}
  for (const part of parts) map[part.type] = part.value
  const weekday = WEEKDAY_NAMES.indexOf(map.weekday)
  const hour = Number(map.hour) % 24
  const minute = Number(map.minute)
  const year = Number(map.year)
  return {
    weekday: weekday < 0 ? new Date(nowMs).getDay() : weekday,
    minutes: hour * 60 + minute,
    hour,
    minute,
    year,
    date: `${map.year}-${map.month}-${map.day}`,
  }
}
