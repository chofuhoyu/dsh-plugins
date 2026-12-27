/**
 * Preview-only scenario. The plugin enters simulated mode through the preview
 * environment, so this entry only reports the scenario. It does not call
 * /usr/bin/pmset or /usr/bin/osascript.
 */
export default async function apply(preview) {
  preview.log('keep-awake-toggle: sleep state is simulated; no administrator prompt or pmset call is made')
}
