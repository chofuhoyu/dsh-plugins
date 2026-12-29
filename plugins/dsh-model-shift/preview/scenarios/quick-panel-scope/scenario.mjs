/**
 * Preview-only scenario for the model-shift quick panel.
 *
 * The runner installs the real plugin into an isolated DSH profile. `prepare`
 * seeds the writable schedule document so the quick panel starts running an
 * always-applicable off-peak rule and has a visible next switch. The fake
 * provider in scenario.json only supplies model metadata; no model request is
 * ever sent and the user's real DSH home is untouched.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export async function prepare(context) {
  const file = join(context.dshHome, 'plugins', 'model-shift', 'schedule.json')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({
    schedule: {
      version: 2,
      enabled: true,
      paused: false,
      timeZone: 'Asia/Shanghai',
      tickSeconds: 3600,
      probeOnSwitch: true,
      guardContextWindow: true,
      chainWindows: false,
      officialFallback: false,
      rules: [
        {
          id: 'deepseek-offpeak',
          label: 'DeepSeek 官方闲时',
          enabled: true,
          timeMode: 'custom',
          days: [0, 1, 2, 3, 4, 5, 6],
          windows: [
            { start: '00:00', end: '09:00' },
            { start: '18:00', end: '23:59' },
          ],
          provider: 'volcengine',
          model: 'deepseek-v4.1-flash',
          fallbacks: [],
        },
        {
          id: 'deepseek-peak',
          label: 'DeepSeek 官方忙时',
          enabled: true,
          timeMode: 'custom',
          days: [0, 1, 2, 3, 4, 5, 6],
          windows: [{ start: '09:00', end: '18:00' }],
          provider: 'volcengine',
          model: 'deepseek-v4.1-pro',
          fallbacks: [],
        },
      ],
    },
    issues: [],
  }, null, 2)}\n`, 'utf8')
  context.log('seeded an always-on preview schedule with a deterministic next switch')
}

export default async function apply(preview) {
  preview.log('model-shift quick panel preview: fake model metadata only, no model request is sent')
}
