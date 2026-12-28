/**
 * Host half of the worktree row icon bundle. The row reads the core
 * `sessionWorktree`, `worktree`, and `workingDirectory` Session summaries, so
 * this entry only enables the Client module.
 */

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'dsh-worktree-row-icon'

/** Enable the Client module without registering host services. */
export function apply() {}
