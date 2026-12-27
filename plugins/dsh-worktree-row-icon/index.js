/**
 * Host half of the worktree row icon bundle. It registers the
 * `worktreeRowIcon` Session projection, which reports whether the Session's
 * log records a worktree, and a read route that supplies the same fact for
 * Sessions whose list summary predates that projection.
 */
import { z } from 'zod'

/** Projection key that the Client reads from each Session summary. */
export const KEY = 'worktreeRowIcon'

/** Read-only route the Client calls to fill Sessions without a cached projection row. */
export const SESSION_FACTS_PATH = '/api/worktree-row-icon'

const stateSchema = z.object({
  cwd: z.string().nullable(),
  worktrees: z.array(z.string()),
}).strict()

const viewSchema = z.boolean()

const CREATED_RECORD = 'plugin:worktree/created'
const ENTERED_RECORD = 'plugin:worktree/entered'
const EARLIER_WORKTREE_RECORD = 'plugin:client-ui-forge/worktree'

/** The worktree path a committed record names, or undefined for any other event. */
function worktreePathOf(event) {
  if (event.ignorable !== true) return undefined
  if (event.type === CREATED_RECORD || event.type === ENTERED_RECORD) {
    return typeof event.data?.path === 'string' ? event.data.path : undefined
  }
  if (event.type === EARLIER_WORKTREE_RECORD && event.data?.action === 'created') {
    return typeof event.data.worktree?.path === 'string' ? event.data.worktree.path : undefined
  }
  return undefined
}

/** The projection definition read by the Client row icon. */
export const worktreeRowProjection = {
  key: KEY,
  stateVersion: 1,
  stateSchema,
  init: header => ({ cwd: header.cwd ?? null, worktrees: [] }),
  apply(state, event) {
    if (event.type === 'workspace-root/change') {
      const cwd = event.data?.cwd
      return typeof cwd === 'string' && cwd !== state.cwd ? { ...state, cwd } : state
    }
    const path = worktreePathOf(event)
    if (path === undefined || path.length === 0 || state.worktrees.includes(path)) return state
    return { ...state, worktrees: [...state.worktrees, path] }
  },
  wire: {
    viewSchema,
    view: state => state.worktrees.length > 0,
  },
}

/**
 * Whether persisted Session states record any worktree. The core `worktree`
 * state keeps both created and entered checkouts; the plugin's own state
 * covers older cache rows.
 * @param states - decoded `worktree` and `worktreeRowIcon` states.
 * @returns whether the Session has a recorded worktree.
 */
export function statesHaveWorktree(states) {
  const worktree = states?.worktree
  if (Array.isArray(worktree?.created) && worktree.created.length > 0) return true
  if (Array.isArray(worktree?.entered) && worktree.entered.length > 0) return true
  return Array.isArray(states?.worktreeRowIcon?.worktrees) && states.worktreeRowIcon.worktrees.length > 0
}

/**
 * Session ids whose persisted states record a worktree, read without opening
 * any Session log.
 * @param query - Session query service.
 * @param data - Session data state cache.
 * @param signal - request cancellation.
 * @returns the ids in list order.
 */
export async function sessionsWithWorktrees(query, data, signal) {
  const records = await query.listSessions(signal)
  const sessions = []
  for (const record of records) {
    const states = data.getStatesFromCache(record.header, ['worktree', 'worktreeRowIcon'])?.states
    if (states !== undefined && statesHaveWorktree(states)) sessions.push(record.header.id)
  }
  return sessions
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/**
 * The Host route that returns every Session with a recorded worktree.
 * @param services - Session query, state cache, and logger available to the route.
 * @returns a Connection fetch route.
 */
export function worktreeFactsRoute({ query, data, logger }) {
  return {
    path: SESSION_FACTS_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        return json({ sessions: await sessionsWithWorktrees(query, data, request.signal) })
      } catch (error) {
        logger?.warn(`dsh-worktree-row-icon: session facts route failed: ${String(error)}`)
        return json({ sessions: [] }, 500)
      }
    },
  }
}

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'dsh-worktree-row-icon'

/** The Session projection registry this plugin registers its unit on. */
export const inject = ['sessionProjections']

/**
 * Register the row icon projection on the Session projection registry.
 * @param ctx - Host plugin context.
 */
export async function apply(ctx) {
  await ctx.sessionProjections.register(worktreeRowProjection)
  ctx.inject(['connection', 'sessionQuery', 'sessionData'], (scope) => {
    const connection = scope.get('connection')
    if (typeof connection?.fetch?.register !== 'function') return
    scope.effect(() => connection.fetch.register(worktreeFactsRoute({
      query: scope.get('sessionQuery'),
      data: scope.get('sessionData'),
      logger: scope.logger,
    })), 'worktree-row-icon: session facts route')
  })
}
