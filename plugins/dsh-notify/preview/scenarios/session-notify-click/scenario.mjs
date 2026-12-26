/**
 * The preview kit adds a bell button to every Session row and posts to its
 * route, which raises the real dsh-notify approval event for the chosen
 * session. This scenario only keeps the hub routing on local approval and
 * reports that the click target is ready to use.
 */

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

export default async function apply(preview) {
  const notify = await preview.waitFor('notify', 20_000)
  let available = false
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (notify.channels().some(channel => channel?.id === 'local')) {
      available = true
      break
    }
    await wait(100)
  }
  if (!available) throw new Error('dsh-notify local channel did not register')
  preview.log('session-notify-click ready: click the bell button on a Session row')
}
