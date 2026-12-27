/**
 * Preview scenario for dsh-always-auto on DSH 0.4.
 *
 * The runner installs the real plugin into an isolated profile. `prepare`
 * seeds the writable profile layer so the settings row starts on Auto; the
 * scenario manifest inserts the real Auto review bundle as a preview overlay.
 * Nothing here opens a model connection or touches the user's DSH home.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function prepare(context) {
  const patch = join(context.dshHome, 'profiles', 'web', 'cordis.patch.yml')
  writeFileSync(patch, [
    '# Preview-only writable profile layer: start with Auto as the new-session default.',
    '- id: always-auto',
    '  config:',
    '    defaultPreset: auto',
    '',
  ].join('\n'))
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default async function apply(preview) {
  const permissions = await preview.waitFor('permissionPresets', 20_000)
  const deadline = Date.now() + 20_000
  while (!permissions.names.includes('auto') && Date.now() < deadline) await wait(50)
  if (!permissions.names.includes('auto')) {
    throw new Error('the real Auto review bundle did not register the Auto permission preset')
  }
  const catalog = permissions.catalog()
  preview.log(`permission catalog: ${catalog.options.map((option) => option.value).join(', ')}`)
  preview.log(`permission default: ${catalog.defaultPreset}`)
}
