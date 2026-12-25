import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseHHMM, formatHHMM, inWindow, localParts, matchRule, matchRuleAt, nextSwitchAt,
  normalizeRules, normalizeSchedule, defaultSchedule, decideSessionAction, preferredDeepSeekProvider,
} from '../lib/engine.js'
import {
  DEEPSEEK_CALENDAR_YEARS, DEEPSEEK_HOLIDAYS, deepseekCalendarStatus, deepseekOfficialPeriod,
} from '../lib/deepseek-calendar.js'

const TZ = 'Asia/Shanghai'
const at = (iso) => Date.parse(iso)

test('HH:mm parsing and formatting round-trip', () => {
  assert.equal(parseHHMM('08:00'), 480)
  assert.equal(parseHHMM('23:59'), 1439)
  assert.equal(parseHHMM('24:00'), null)
  assert.equal(parseHHMM('8:00'), 480)
  assert.equal(parseHHMM('8:0'), null)
  assert.equal(parseHHMM('abc'), null)
  assert.equal(formatHHMM(480), '08:00')
  assert.equal(formatHHMM(1439), '23:59')
})

test('inWindow handles normal and cross-midnight windows', () => {
  assert.equal(inWindow(500, 480, 600), true)
  assert.equal(inWindow(479, 480, 600), false)
  assert.equal(inWindow(600, 480, 600), false)
  assert.equal(inWindow(1380, 1380, 120), true)
  assert.equal(inWindow(60, 1380, 120), true)
  assert.equal(inWindow(120, 1380, 120), false)
  assert.equal(inWindow(600, 600, 600), false)
})

test('localParts uses the requested zone', () => {
  const parts = localParts(at('2026-11-18T09:30:00Z'), TZ)
  assert.equal(parts.weekday, 3)
  assert.equal(parts.minutes, 17 * 60 + 30)
  const utc = localParts(at('2026-11-18T09:30:00Z'), 'UTC')
  assert.equal(utc.minutes, 9 * 60 + 30)
})

test('matchRule returns the first matching enabled rule, else the first enabled one', () => {
  const rules = normalizeRules([
    { id: 'night', provider: 'p', model: 'm1', days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '23:00', end: '08:00' }] },
    { id: 'day', provider: 'p', model: 'm2', days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '08:00', end: '23:00' }] },
    { id: 'off', enabled: false, provider: 'p', model: 'm3', days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '00:00', end: '23:59' }] },
  ])
  assert.equal(matchRule(rules, 3, 10 * 60).id, 'day')
  assert.equal(matchRule(rules, 3, 23 * 60 + 30).id, 'night')
  assert.equal(matchRule(rules, 3, 2 * 60).id, 'night')
  // 07:30 is inside 23:00-08:00 as well.
  assert.equal(matchRule(rules, 3, 7 * 60 + 30).id, 'night')
})

test('matchRule falls back to the first enabled rule when nothing matches', () => {
  const rules = normalizeRules([
    { id: 'weekday-day', provider: 'p', model: 'm1', days: [1, 2, 3, 4, 5], windows: [{ start: '09:00', end: '18:00' }] },
    { id: 'weekend', provider: 'p', model: 'm2', days: [0, 6], windows: [{ start: '00:00', end: '23:59' }] },
  ])
  // Saturday 12:00 matches the weekend rule.
  assert.equal(matchRule(rules, 6, 12 * 60).id, 'weekend')
  // Tuesday 20:00 matches nothing and falls back to the first enabled rule.
  assert.equal(matchRule(rules, 2, 20 * 60).id, 'weekday-day')
})

test('matchRule ignores a disabled rule even when its window matches first', () => {
  const rules = normalizeRules([
    { id: 'off', enabled: false, provider: 'p', model: 'm0', days: [3], windows: [{ start: '00:00', end: '23:59' }] },
    { id: 'on', provider: 'p', model: 'm1', days: [3], windows: [{ start: '09:00', end: '18:00' }] },
  ])
  assert.equal(matchRule(rules, 3, 10 * 60).id, 'on')
  assert.equal(matchRule(rules, 3, 20 * 60).id, 'on')
})

test('nextSwitchAt finds the upcoming boundary', () => {
  const rules = normalizeRules(defaultSchedule().rules)
  const now = at('2026-11-18T14:59:00Z') // Wednesday 22:59 Asia/Shanghai
  const next = nextSwitchAt(rules, now, TZ)
  assert.equal(next, at('2026-11-19T01:00:00Z')) // Thursday 09:00 Asia/Shanghai
})

test('nextSwitchAt aligns to the real minute boundary even when called mid-minute', () => {
  const rules = normalizeRules(defaultSchedule().rules)
  const next = nextSwitchAt(rules, at('2026-12-16T00:59:30Z'), TZ) // Wednesday 08:59:30
  assert.equal(next, at('2026-12-16T01:00:00Z'))
})

test('nextSwitchAt detects windows shorter than fifteen minutes', () => {
  const rules = normalizeRules([
    { id: 'before', provider: 'p', model: 'm1', days: [3], windows: [{ start: '08:00', end: '10:05' }] },
    { id: 'short', provider: 'p', model: 'm2', days: [3], windows: [{ start: '10:05', end: '10:10' }] },
    { id: 'after', provider: 'p', model: 'm3', days: [3], windows: [{ start: '10:10', end: '18:00' }] },
  ])
  const now = at('2026-12-16T02:00:00Z') // Wednesday 10:00 Asia/Shanghai
  assert.equal(matchRuleAt(rules, now).id, 'before')
  assert.equal(nextSwitchAt(rules, now, TZ), at('2026-12-16T02:05:00Z'))
  assert.equal(matchRuleAt(rules, at('2026-12-16T02:07:00Z')).id, 'short')
})

test('nextSwitchAt returns null for a single always-on rule', () => {
  const rules = normalizeRules([
    { id: 'only', provider: 'p', model: 'm', days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '00:00', end: '23:59' }] },
  ])
  assert.equal(nextSwitchAt(rules, at('2026-11-18T09:00:00Z'), TZ), null)
})

test('normalizeRules drops unusable rules and dedupes ids', () => {
  const rules = normalizeRules([
    { id: 'x', provider: 'p', model: 'm', days: [1], windows: [{ start: '08:00', end: '09:00' }] },
    { id: 'x', provider: 'p', model: 'm2', days: [2], windows: [{ start: '10:00', end: '11:00' }] },
    { id: 'bad', provider: '', model: 'm', days: [1], windows: [{ start: '08:00', end: '09:00' }] },
  ])
  assert.equal(rules.length, 2)
  assert.deepEqual(rules.map((rule) => rule.id), ['x', 'x-2'])
})

test('normalizeRules accepts DeepSeek modes without weekday or window data', () => {
  const rules = normalizeRules([
    { id: 'peak', timeMode: 'deepseek-peak', provider: 'p', model: 'm1', days: [], windows: [] },
    { id: 'off', timeMode: 'deepseek-offpeak', provider: 'p', model: 'm2', days: [3], windows: [{ start: '08:00', end: '09:00' }] },
    { id: 'invalid', timeMode: 'something-else', provider: 'p', model: 'm3', days: [], windows: [] },
  ])
  assert.equal(rules.length, 2)
  assert.equal(rules[0].timeMode, 'deepseek-peak')
  assert.deepEqual(rules[0].days, [])
  assert.deepEqual(rules[0].windows, [])
  assert.equal(rules[1].timeMode, 'deepseek-offpeak')
  assert.deepEqual(rules[1].days, [])
  assert.deepEqual(rules[1].windows, [])
})

test('normalizeSchedule clamps values and falls back when every rule is invalid', () => {
  const { schedule, issues } = normalizeSchedule({ tickSeconds: 1, rules: [{ id: 'nope' }] })
  assert.equal(schedule.tickSeconds, 5)
  assert.equal(schedule.rules.length, 2)
  assert.equal(issues.length, 1)
  assert.equal(schedule.version, 2)
  assert.equal(schedule.enabled, false)
  assert.deepEqual(schedule.rules.map((rule) => rule.timeMode), ['deepseek-peak', 'deepseek-offpeak'])
  const ok = normalizeSchedule({ tickSeconds: 99999, timeZone: 'UTC' })
  assert.equal(ok.schedule.tickSeconds, 3600)
  assert.equal(ok.schedule.timeZone, 'UTC')
})

test('a fresh schedule uses the safe defaults without reporting invalid rules', () => {
  const fresh = normalizeSchedule(undefined)
  assert.deepEqual(fresh.issues, [])
  assert.equal(fresh.schedule.enabled, false)
  assert.equal(fresh.schedule.rules.length, 2)
  const explicitlyEmpty = normalizeSchedule({ rules: [] })
  assert.equal(explicitlyEmpty.issues.length, 1)
  assert.equal(explicitlyEmpty.schedule.rules.length, 2)
  assert.equal(normalizeSchedule(undefined, { deepSeekProvider: 'deepseek-account' }).schedule.rules[1].provider, 'deepseek-account')
  assert.equal(preferredDeepSeekProvider(['volcengine', 'deepseek-account', 'deepseek-official']), 'deepseek-account')
  assert.equal(preferredDeepSeekProvider([{ id: 'deepseek-official' }]), 'deepseek-official')
  assert.equal(preferredDeepSeekProvider(['volcengine']), 'deepseek-official')
})

test('normalizeSchedule preserves a mixed custom and DeepSeek schedule', () => {
  const { schedule, issues } = normalizeSchedule({
    enabled: true,
    rules: [
      { id: 'peak', timeMode: 'deepseek-peak', provider: 'volcengine', model: 'deepseek-v4.1-flash', fallbacks: [] },
      { id: 'off', timeMode: 'deepseek-offpeak', provider: 'deepseek-official', model: 'deepseek-flash', fallbacks: [] },
      { id: 'custom', timeMode: 'custom', provider: 'p', model: 'm', days: [1], windows: [{ start: '08:00', end: '09:00' }] },
    ],
  })
  assert.deepEqual(issues, [])
  assert.equal(schedule.enabled, true)
  assert.equal(schedule.rules.length, 3)
  assert.equal(schedule.rules[2].timeMode, 'custom')
  assert.equal(schedule.rules[2].windows[0].start, '08:00')
})

test('invalid stored rules fail closed instead of enabling the sample DeepSeek targets', () => {
  const { schedule, issues } = normalizeSchedule({
    enabled: true,
    rules: [{ id: 'invalid', provider: '', model: '', timeMode: 'deepseek-peak' }],
  })
  assert.equal(schedule.enabled, false)
  assert.equal(schedule.rules.length, 2)
  assert.equal(schedule.rules[0].provider, 'volcengine')
  assert.equal(issues.length, 1)

  const partial = normalizeSchedule({
    enabled: true,
    rules: [
      { id: 'valid', provider: 'p', model: 'm', days: [1], windows: [{ start: '08:00', end: '09:00' }] },
      { id: 'invalid', provider: '', model: '' },
    ],
  })
  assert.equal(partial.schedule.enabled, true)
  assert.equal(partial.schedule.rules.length, 1)
  assert.match(partial.issues[0], /已忽略 1 条/)
})

test('legacy version 1 custom schedules migrate without losing matches', () => {
  const legacy = {
    version: 1,
    enabled: true,
    paused: false,
    timeZone: 'Asia/Shanghai',
    tickSeconds: 20,
    chainWindows: false,
    rules: [
      { id: 'day', provider: 'p', model: 'm1', days: [1, 2, 3, 4, 5], windows: [{ start: '08:00', end: '18:00' }] },
      { id: 'night', provider: 'p', model: 'm2', days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '20:00', end: '08:00' }] },
    ],
  }
  const { schedule, issues } = normalizeSchedule(legacy)
  assert.deepEqual(issues, [])
  assert.equal(schedule.version, 2)
  assert.equal(schedule.enabled, true)
  assert.deepEqual(schedule.rules.map((rule) => rule.timeMode), ['custom', 'custom'])
  assert.equal(matchRuleAt(schedule.rules, at('2026-12-16T02:00:00Z')).id, 'day') // Wed 10:00
  assert.equal(matchRuleAt(schedule.rules, at('2026-12-16T13:00:00Z')).id, 'night') // Wed 21:00
})

test('invalid time zones are rejected with a visible issue and fall back to Beijing time', () => {
  const { schedule, issues } = normalizeSchedule({
    timeZone: 'Mars/Olympus',
    rules: [{ id: 'valid', provider: 'p', model: 'm', days: [1], windows: [{ start: '08:00', end: '09:00' }] }],
  })
  assert.equal(schedule.timeZone, 'Asia/Shanghai')
  assert.match(issues[0], /无效时区/)
  assert.equal(localParts(at('2026-12-16T02:00:00Z'), 'Mars/Olympus').minutes, 10 * 60)
})

test('equal start/end windows are invalid and dropped', () => {
  const rules = normalizeRules([
    { id: 'empty', provider: 'p', model: 'm', days: [1], windows: [{ start: '09:00', end: '09:00' }] },
    { id: 'valid', provider: 'p', model: 'm', days: [1], windows: [{ start: '09:00', end: '10:00' }] },
  ])
  assert.deepEqual(rules.map((rule) => rule.id), ['valid'])
})

test('chaining moves a later rule start onto the previous end', () => {
  const { schedule } = normalizeSchedule({
    rules: [
      { id: 'day', provider: 'p', model: 'm1', days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '08:00', end: '23:00' }] },
      { id: 'night', provider: 'p', model: 'm2', days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '23:30', end: '08:00' }] },
    ],
  })
  assert.equal(schedule.chainWindows, true)
  assert.equal(schedule.rules[1].windows[0].start, '23:00')
  assert.equal(schedule.rules[1].windows[0].end, '08:00')
})

test('chaining uses the last window end of a multi-window rule', () => {
  const { schedule } = normalizeSchedule({
    rules: [
      { id: 'a', provider: 'p', model: 'm1', days: [1], windows: [{ start: '08:00', end: '12:00' }, { start: '14:00', end: '18:00' }] },
      { id: 'b', provider: 'p', model: 'm2', days: [1], windows: [{ start: '19:30', end: '23:00' }] },
    ],
  })
  assert.equal(schedule.rules[1].windows[0].start, '18:00')
  assert.equal(schedule.rules[0].windows[1].start, '14:00')
})

test('chaining can be turned off', () => {
  const { schedule } = normalizeSchedule({
    chainWindows: false,
    rules: [
      { id: 'a', provider: 'p', model: 'm1', days: [1], windows: [{ start: '08:00', end: '23:00' }] },
      { id: 'b', provider: 'p', model: 'm2', days: [1], windows: [{ start: '23:30', end: '08:00' }] },
    ],
  })
  assert.equal(schedule.chainWindows, false)
  assert.equal(schedule.rules[1].windows[0].start, '23:30')
})

test('chaining skips DeepSeek rules and does not link across them', () => {
  const { schedule } = normalizeSchedule({
    rules: [
      { id: 'a', provider: 'p', model: 'm1', days: [1], windows: [{ start: '08:00', end: '12:00' }] },
      { id: 'peak', timeMode: 'deepseek-peak', provider: 'p', model: 'm2' },
      { id: 'b', provider: 'p', model: 'm3', days: [1], windows: [{ start: '19:30', end: '23:00' }] },
    ],
  })
  assert.equal(schedule.rules[1].windows.length, 0)
  assert.equal(schedule.rules[2].windows[0].start, '19:30')
})

test('matchRuleAt selects DeepSeek peak and off-peak rules using Beijing time', () => {
  const rules = normalizeSchedule({ rules: defaultSchedule().rules }).schedule.rules
  assert.equal(matchRuleAt(rules, at('2026-12-16T02:00:00Z')).id, 'deepseek-peak') // Wednesday 10:00
  assert.equal(matchRuleAt(rules, at('2026-12-16T04:00:00Z')).id, 'deepseek-offpeak') // Wednesday 12:00
  assert.equal(matchRuleAt(rules, at('2026-12-16T06:00:00Z')).id, 'deepseek-peak') // Wednesday 14:00
  assert.equal(matchRuleAt(rules, at('2026-12-16T10:00:00Z')).id, 'deepseek-offpeak') // Wednesday 18:00
  assert.equal(matchRuleAt(rules, at('2026-12-16T10:00:00Z'), 'UTC').id, 'deepseek-offpeak')
})

test('matchRuleAt can mix custom and DeepSeek rules in order', () => {
  const rules = normalizeRules([
    { id: 'lunch', provider: 'p', model: 'lunch', days: [3], windows: [{ start: '12:00', end: '14:00' }] },
    { id: 'peak', timeMode: 'deepseek-peak', provider: 'p', model: 'peak' },
    { id: 'off', timeMode: 'deepseek-offpeak', provider: 'p', model: 'off' },
  ])
  assert.equal(matchRuleAt(rules, at('2026-12-16T04:30:00Z')).id, 'lunch') // Wed 12:30
  assert.equal(matchRuleAt(rules, at('2026-12-16T06:00:00Z')).id, 'peak') // Wed 14:00
  assert.equal(matchRuleAt(rules, at('2026-12-19T02:00:00Z')).id, 'off') // Sat 10:00
})

test('DeepSeek weekday peak windows use inclusive starts and exclusive ends', () => {
  const cases = [
    ['2026-12-16T00:59:00Z', 'offpeak'], // Wed 08:59
    ['2026-12-16T01:00:00Z', 'peak'], // Wed 09:00
    ['2026-12-16T03:59:00Z', 'peak'], // Wed 11:59
    ['2026-12-16T04:00:00Z', 'offpeak'], // Wed 12:00
    ['2026-12-16T05:59:00Z', 'offpeak'], // Wed 13:59
    ['2026-12-16T06:00:00Z', 'peak'], // Wed 14:00
    ['2026-12-16T09:59:00Z', 'peak'], // Wed 17:59
    ['2026-12-16T10:00:00Z', 'offpeak'], // Wed 18:00
  ]
  for (const [iso, period] of cases) assert.equal(deepseekOfficialPeriod(at(iso)), period, iso)
})

test('DeepSeek weekends, statutory holidays, and make-up workdays are off-peak', () => {
  assert.equal(deepseekOfficialPeriod(at('2026-12-19T02:00:00Z')), 'offpeak') // Saturday 10:00
  assert.equal(deepseekOfficialPeriod(at('2026-12-20T02:00:00Z')), 'offpeak') // Sunday 10:00
  assert.equal(deepseekOfficialPeriod(at('2026-10-01T02:00:00Z')), 'offpeak') // National Day, Thursday 10:00
  assert.equal(deepseekOfficialPeriod(at('2026-10-10T02:00:00Z')), 'offpeak') // make-up Saturday
  assert.equal(deepseekOfficialPeriod(at('2026-02-24T02:00:00Z')), 'peak') // Tuesday after Spring Festival
  assert.equal(deepseekOfficialPeriod(at('2027-02-12T02:00:00Z')), 'offpeak') // Spring Festival, Friday
  assert.equal(deepseekOfficialPeriod(at('2027-02-15T02:00:00Z')), 'peak') // Monday after the holiday
})

test('DeepSeek calendar reports its coverage window', () => {
  assert.deepEqual(DEEPSEEK_CALENDAR_YEARS, [2026, 2027])
  const holiday = deepseekCalendarStatus(at('2026-10-01T02:00:00Z'))
  assert.equal(holiday.period, 'offpeak')
  assert.equal(holiday.holiday, '国庆节')
  assert.equal(holiday.covered, true)
  assert.equal(deepseekCalendarStatus(at('2028-01-03T02:00:00Z')).covered, false)
  assert.equal(Object.keys(DEEPSEEK_HOLIDAYS).length, 37)
})

test('nextSwitchAt scans across a long statutory-holiday bridge', () => {
  const rules = normalizeRules(defaultSchedule().rules)
  const now = at('2027-02-05T00:00:00Z') // Friday 08:00, Spring Festival
  assert.equal(matchRuleAt(rules, now).id, 'deepseek-offpeak')
  assert.equal(nextSwitchAt(rules, now, TZ), at('2027-02-15T01:00:00Z')) // Monday 09:00
})

test('decideSessionAction respects a manual change only inside the same slot', () => {
  const target = { provider: 'p', model: 'A' }
  const manual = { provider: 'p', model: 'B' }

  // Same slot, the user picked B after we set A: keep B.
  assert.deepEqual(decideSessionAction({
    slotChanged: false, current: manual, previous: 'p/A', target, explicitKey: null,
  }), { action: 'keep', reason: '本档内被手动改过，保留用户选择' })

  // Crossing into another slot: the schedule takes over again.
  assert.deepEqual(decideSessionAction({
    slotChanged: true, current: manual, previous: 'p/A', target, explicitKey: null,
  }), { action: 'proceed' })

  // Nothing changed: no-op path still proceeds (select of an equal choice is a no-op).
  assert.deepEqual(decideSessionAction({
    slotChanged: false, current: target, previous: 'p/A', target, explicitKey: null,
  }), { action: 'proceed' })

  // First observation after a restart has no baseline: proceed.
  assert.deepEqual(decideSessionAction({
    slotChanged: true, current: manual, previous: undefined, target, explicitKey: null,
  }), { action: 'proceed' })
})

test('decideSessionAction keeps an explicit pin across slots', () => {
  const target = { provider: 'p', model: 'A' }
  const pinned = { provider: 'p', model: 'X' }

  assert.deepEqual(decideSessionAction({
    slotChanged: true, current: pinned, previous: 'p/X', target, explicitKey: 'p/X',
  }), { action: 'keep', reason: '面板显式钉住，保留你的选择' })

  // The user changed again: drop the pin and let the schedule act.
  assert.deepEqual(decideSessionAction({
    slotChanged: true, current: { provider: 'p', model: 'Y' }, previous: 'p/X', target, explicitKey: 'p/X',
  }), { action: 'proceed', dropExplicit: true })
})

test('observed manual overrides expire at a slot boundary without resurrecting old baselines', () => {
  const target = { provider: 'p', model: 'A' }
  const manual = { provider: 'p', model: 'B' }
  assert.deepEqual(decideSessionAction({
    slotChanged: false, current: manual, previous: 'p/A', target,
    explicitKey: null, manualKey: 'p/B', manualKnown: true,
  }), { action: 'keep', reason: '本档内被手动改过，保留用户选择' })
  assert.deepEqual(decideSessionAction({
    slotChanged: true, current: manual, previous: 'p/A', target,
    explicitKey: null, manualKey: 'p/B', manualKnown: true,
  }), { action: 'proceed' })
  // Once the host has an authoritative manual-state map, a stale previous
  // target from an older slot must not make a retry look like a fresh manual pick.
  assert.deepEqual(decideSessionAction({
    slotChanged: false, current: manual, previous: 'p/OLD', target,
    explicitKey: null, manualKey: null, manualKnown: true,
  }), { action: 'proceed' })
})
