/**
 * Preview-only check of the unified notification settings page.
 *
 * The single in-memory Preview channel makes the live channel registry visible
 * in the hub's routing matrix. No event is raised, no Bark request is made and
 * no browser or system notification is shown.
 */

export default async function apply(preview) {
  const notify = await preview.waitFor('notify', 20_000)
  const dispose = notify.registerChannel({
    id: 'preview',
    label: 'Preview',
    deliver: async () => ({ ok: true }),
  })
  preview.cleanup(dispose)
}
