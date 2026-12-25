/**
 * DeepSeek official API peak/off-peak calendar.
 *
 * Source: https://api-docs.deepseek.com/zh-cn/quick_start/pricing/ (checked
 * 2026-12-21). Peak hours are Beijing time, Monday-Friday excluding Chinese
 * statutory public holidays, 09:00-12:00 and 14:00-18:00. Every other instant
 * is off-peak, including weekends, statutory holidays, and weekend make-up
 * workdays (the pricing rule follows the named weekday, not the work calendar).
 *
 * Statutory holiday dates come from the State Council notices mirrored by
 * https://github.com/NateScarlet/holiday-cn (MIT). The table below keeps only
 * isOffDay dates that fall Monday-Friday; weekends are already off-peak.
 */

import { localParts } from './time.js'

export const DEEPSEEK_TIME_ZONE = 'Asia/Shanghai'

export const DEEPSEEK_PEAK_WINDOWS = Object.freeze([
  Object.freeze({ start: '09:00', end: '12:00' }),
  Object.freeze({ start: '14:00', end: '18:00' }),
])

export const DEEPSEEK_CALENDAR_YEARS = Object.freeze([2026, 2027])

export const DEEPSEEK_CALENDAR_SOURCES = Object.freeze([
  Object.freeze({
    year: 2026,
    title: '国务院办公厅关于2026年部分节假日安排的通知',
    url: 'https://www.gov.cn/zhengce/content/202511/content_7047090.htm',
  }),
  Object.freeze({
    year: 2027,
    title: '国务院办公厅关于2027年部分节假日安排的通知',
    url: 'https://www.gov.cn/gongbao/2026/issue_13106/202611/content_7086651.html',
  }),
])

/** Weekday statutory holidays, keyed by Beijing calendar date. */
export const DEEPSEEK_HOLIDAYS = Object.freeze({
  '2026-01-01': '元旦',
  '2026-01-02': '元旦',
  '2026-02-16': '春节',
  '2026-02-17': '春节',
  '2026-02-18': '春节',
  '2026-02-19': '春节',
  '2026-02-20': '春节',
  '2026-02-23': '春节',
  '2026-04-06': '清明节',
  '2026-05-01': '劳动节',
  '2026-05-04': '劳动节',
  '2026-05-05': '劳动节',
  '2026-06-19': '端午节',
  '2026-09-25': '中秋节',
  '2026-10-01': '国庆节',
  '2026-10-02': '国庆节',
  '2026-10-05': '国庆节',
  '2026-10-06': '国庆节',
  '2026-10-07': '国庆节',
  '2027-01-01': '元旦',
  '2027-02-05': '春节',
  '2027-02-08': '春节',
  '2027-02-09': '春节',
  '2027-02-10': '春节',
  '2027-02-11': '春节',
  '2027-02-12': '春节',
  '2027-04-05': '清明节',
  '2027-05-03': '劳动节',
  '2027-05-04': '劳动节',
  '2027-05-05': '劳动节',
  '2027-06-09': '端午节',
  '2027-09-15': '中秋节',
  '2027-10-01': '国庆节',
  '2027-10-04': '国庆节',
  '2027-10-05': '国庆节',
  '2027-10-06': '国庆节',
  '2027-10-07': '国庆节',
})

function periodFromParts(parts) {
  if (parts.weekday === 0 || parts.weekday === 6) return 'offpeak'
  if (Object.hasOwn(DEEPSEEK_HOLIDAYS, parts.date)) return 'offpeak'
  const minutes = parts.minutes
  if ((minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60)) return 'peak'
  return 'offpeak'
}

/** Current DeepSeek official API pricing period at an instant. */
export function deepseekOfficialPeriod(nowMs = Date.now()) {
  return periodFromParts(localParts(nowMs, DEEPSEEK_TIME_ZONE))
}

/** Calendar classification plus coverage metadata for status and diagnostics. */
export function deepseekCalendarStatus(nowMs = Date.now()) {
  const parts = localParts(nowMs, DEEPSEEK_TIME_ZONE)
  return {
    period: periodFromParts(parts),
    date: parts.date,
    year: parts.year,
    weekday: parts.weekday,
    minutes: parts.minutes,
    holiday: DEEPSEEK_HOLIDAYS[parts.date] || null,
    timeZone: DEEPSEEK_TIME_ZONE,
    covered: DEEPSEEK_CALENDAR_YEARS.includes(parts.year),
    coverageStart: DEEPSEEK_CALENDAR_YEARS[0],
    coverageEnd: DEEPSEEK_CALENDAR_YEARS[DEEPSEEK_CALENDAR_YEARS.length - 1],
  }
}
