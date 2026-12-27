/**
 * Preview-only unmanaged state. The controller reads this scenario id from the
 * preview environment and starts with enabled-but-unmanaged simulated sleep
 * state; no pmset call or administrator prompt is made.
 */
export default async function apply(preview) {
  preview.log('keep-awake-leftover: unmanaged sleep state is simulated; no administrator prompt or pmset call is made')
}
