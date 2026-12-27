/**
 * Seed the disposable DSH with a small, real session history.
 *
 * The sample sessions go through DSH's Session data and projection-cache APIs
 * so the running version owns the on-disk format and the sidebar's cached list
 * values. They are attached to the preview's own default workspace.
 */
import { PREVIEW_SESSIONS, buildPreviewEvents } from './history.js'

/**
 * DSH's current `SESSION_FORMAT_VERSION`. The preview kit cannot import the
 * shipped `@deepseek-ai/dsh-session` package through the profile's module
 * resolution, so keep this value in sync with the format-specific sample
 * event builder in history.js when DSH changes its session format.
 */
const SESSION_FORMAT_VERSION = 4

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Initialize the preview's default workspace and store the sample sessions.
 *
 * @param {object} ctx - Host plugin context.
 * @param {{ waitFor: (name: string, timeoutMs?: number) => Promise<any>, log: (message: string) => void }} api - preview kit helpers.
 * @returns {Promise<number>} number of seeded sessions, or zero when history is not applicable.
 */
export async function seedPreviewHistory(ctx, api) {
  const sessions = await api.waitFor('sessions', 20_000)
  const sessionData = await api.waitFor('sessionData', 20_000)
  const workspaceRegistry = await api.waitFor('workspaceRegistry', 20_000)
  const workspaceController = await api.waitFor('workspaceController', 20_000)
  const projectionCache = await api.waitFor('sessionProjectionCache', 20_000)

  // The runner's generated preview patch points workspace-controller.documentsDirectory
  // at this run's short temp directory, so initialization never reads or creates
  // anything in the user's Documents directory.
  const initialized = await workspaceController.initializeDefault(AbortSignal.timeout(20_000))
  const view = initialized?.workspace
  const workspace = view === undefined ? undefined : workspaceRegistry.get(view.workspaceId)
  if (workspace === undefined) {
    api.log('basic history skipped: the default workspace already has history or is unavailable')
    return 0
  }
  // DSH 0.4 moved a workspace's directory onto its default environment.
  const mainDirectory = workspace.path
    ?? workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)

  const now = Date.now()
  // attachSession prepends, so write oldest first to leave newest first.
  const samples = [...PREVIEW_SESSIONS].sort((left, right) => right.createdAgoMs - left.createdAgoMs)
  let seeded = 0

  for (const sample of samples) {
    const createdAt = now - sample.createdAgoMs
    const data = await sessionData.create({
      version: SESSION_FORMAT_VERSION,
      id: sample.id,
      createdAt,
      isSeeded: false,
      cwd: mainDirectory,
      delegationDepth: 0,
      agentPreset: 'standard',
    }, { seed: buildPreviewEvents(sample, createdAt) })

    try {
      const session = sessions.prepare(data, { mode: 'create' })
      await data.flush()
      try {
        // Without this checkpoint the cold list row has no title or blank flag.
        await projectionCache.write(session)
      } catch (error) {
        api.log(`basic history list metadata for ${sample.id} was not written: ${messageOf(error)}`)
      }
    } finally {
      await data.close()
    }
    await workspace.attachSession(sample.id)
    seeded += 1
  }

  api.log(`seeded ${seeded} sample session(s) in ${mainDirectory}`)
  return seeded
}
