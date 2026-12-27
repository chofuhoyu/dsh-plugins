/**
 * Preview-only unified DSH 0.4 migration acceptance.
 *
 * The Web UI creates and selects its own blank Session in the runner's
 * disposable workspace. Once that Session's Agent is live, this scenario
 * preloads the tool-call events a real Auto review ask would leave behind and
 * opens the ask on that selected Session so the first visit lands on the
 * pending approval card. Only model requests and tool execution are absent.
 */

import { watchBlankSessionApprovals } from '../../approval-watcher.mjs'

const COMMAND = "$d = '.preview/outside-documents'; if (Test-Path $d) { Get-ChildItem $d -Recurse | Select-Object -First 8 }"
const REASON = '该命令会读取项目外的真实用户文档目录，且未获得明确授权。'
const CALL_ID = 'preview-migration-0-4'
const PREVIEW_ANNOTATIONS = [
  {
    quote: '.preview/outside-documents',
    title: '固定指向预览目录',
    note: '该路径来自 $d；如果它被指向用户文档目录，后续读取就会落在项目之外。',
  },
  {
    quote: 'Get-ChildItem $d -Recurse',
    title: '递归枚举整个目录',
    note: '-Recurse 会遍历 $d 下的全部子目录和文件，可能读取到项目外的真实用户文档。',
  },
  {
    quote: 'Select-Object -First 8',
    title: '只限制返回条数',
    note: '这里只截取前 8 条输出，并不会缩小上面的递归读取范围。',
  },
]

export default async function apply(preview) {
  await preview.waitFor('notify', 20_000)
  await preview.waitFor('autoReviewFeedback', 20_000)
  await preview.waitFor('permissionPresets', 20_000)
  const llm = await preview.waitFor('llm', 20_000)
  const defaultModel = await preview.waitFor('agentDefaultModel', 20_000)
  const previewAdapter = {
    providerInfo: provider => ({ id: provider, name: 'Preview' }),
    providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined,
    imageRequestTarget: (_provider, _model, image) => ({
      width: image.width,
      height: image.height,
      maxImageBytes: image.bytes,
      imageTargetBytes: image.bytes,
    }),
    listModels: async provider => [{
      provider,
      id: 'preview-model',
      name: 'Preview model',
      description: 'Local preview only; no model request is made.',
    }],
    resolveModel: async (provider, model) => ({ provider, id: model, name: 'Preview model' }),
    prepareCall: async (provider, model) => ({
      model: await previewAdapter.resolveModel(provider, model),
      stream: options => previewAdapter.stream(options),
    }),
    async *stream() {
      const output = JSON.stringify({ annotations: PREVIEW_ANNOTATIONS })
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: output }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  preview.cleanup(llm.registerAdapter(['preview'], previewAdapter))
  await defaultModel.saveSelection({ provider: 'preview', model: 'preview-model' })

  const agents = await preview.waitFor('agents', 20_000)
  const approval = await preview.waitFor('approval', 20_000)
  const gateway = await preview.waitFor('typertGateway', 20_000)

  // The runner waits for this apply step before it prints the DSH URL, so the
  // browser cannot be open yet. Finish the scenario, then attach the ask to
  // the blank Session the Web UI selects on its first visit.
  void watchBlankSessionApprovals(preview, {
    approval,
    gateway,
    agents,
    command: COMMAND,
    reason: REASON,
    callId: CALL_ID,
  }).catch(error => {
    preview.log(`approval preview failed: ${error instanceof Error ? error.message : String(error)}`)
  })
  preview.log('scenario ready; approvals attach to the blank Sessions the Web UI selects')
}
