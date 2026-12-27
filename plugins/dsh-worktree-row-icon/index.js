/**
 * Host half of the worktree row icon bundle. It registers the
 * `worktreeRowIcon` Session projection, which reports whether the Session's
 * recorded working directory lies inside a worktree recorded in its log.
 */
import { isAbsolute, relative, sep } from 'node:path'
import { z } from 'zod'

/** Projection key that the Client reads from each Session summary. */
export const KEY = 'worktreeRowIcon'

const stateSchema = z.object({
  cwd: z.string().nullable(),
  worktrees: z.array(z.string()),
}).strict()

const viewSchema = z.boolean()

const CREATED_RECORD = 'plugin:worktree/created'
const ENTERED_RECORD = 'plugin:worktree/entered'
const EARLIER_WORKTREE_RECORD = 'plugin:client-ui-forge/worktree'

/** Whether `path` is `root` or lies below it. */
function within(root, path) {
  const rest = relative(root, path)
  return rest === '' || (rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest))
}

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
    view: state => state.cwd !== null && state.worktrees.some(path => within(path, state.cwd)),
  },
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
}
