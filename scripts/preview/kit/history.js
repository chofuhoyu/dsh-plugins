/**
 * Basic sample conversations for the disposable preview DSH.
 *
 * These sessions are ordinary completed turns stored through DSH's own Session
 * APIs. They are static fixture text: no model is called and no scenario entry
 * runs to create them.
 */

/**
 * A few short conversations, newest first, for the preview sidebar.
 * The titles and bodies are deliberately generic so they stay useful for any
 * plugin's preview and never refer to files that some workspace may not have.
 */
export const PREVIEW_SESSIONS = [
  {
    id: 'preview-sample-release-notes',
    title: '示例会话：准备发布说明',
    createdAgoMs: 2 * 60 * 60 * 1000,
    turns: [
      {
        user: '把这次改动整理成三条简短的发布说明。',
        assistant: '- 优化了设置页在窄窗口下的排版。\n- 补充了快速开始文档和示例配置。\n- 修复了构建脚本在全新环境中无法找到依赖的问题。',
      },
    ],
  },
  {
    id: 'preview-sample-build-failure',
    title: '示例会话：排查构建失败',
    createdAgoMs: 26 * 60 * 60 * 1000,
    turns: [
      {
        user: '运行构建时提示找不到依赖，应该从哪里开始排查？',
        assistant: '先确认当前 Node 版本与包管理器是否符合项目要求，再检查依赖是否已完整安装。可以删除本地依赖目录后重新安装，并查看完整的错误堆栈，确认是哪一个包缺失。',
      },
      {
        user: '重新安装依赖之后还是失败，下一步呢？',
        assistant: '检查锁文件是否与包清单一致，再确认构建脚本是否引用了尚未生成的产物。如果错误仍然存在，保存完整的构建日志，并从第一个报错的位置开始定位。',
      },
    ],
  },
  {
    id: 'preview-sample-project-structure',
    title: '示例会话：梳理项目结构',
    createdAgoMs: 3 * 24 * 60 * 60 * 1000,
    turns: [
      {
        user: '帮我快速梳理一下这个项目，应该先从哪些文件看起？',
        assistant: '建议先读 README 和包清单，确认入口、脚本和目录约定；再沿着入口文件查看核心模块及其测试。这样能先建立整体结构，再深入具体实现。',
      },
      {
        user: '把需要优先关注的三个方面列出来。',
        assistant: '1. 先看启动流程和配置从哪里加载。\n2. 再看核心模块之间的依赖关系与扩展点。\n3. 最后对照测试和示例，确认主要使用路径与边界行为。',
      },
    ],
  },
]

/**
 * Build the complete stored event stream for one sample conversation.
 *
 * Every event is a plain serializable object in DSH's current session format;
 * the caller supplies the format version and header elsewhere. A session ends
 * with a completed turn so opening it never triggers resume-time crash repair.
 *
 * @param {typeof PREVIEW_SESSIONS[number]} sample - sample conversation metadata and turns.
 * @param {number} createdAt - session creation time in Unix epoch milliseconds.
 * @returns {object[]} contiguous session events without the header.
 */
export function buildPreviewEvents(sample, createdAt) {
  let seq = 0
  let time = createdAt
  const events = []
  const add = (type, data, extra = {}) => {
    events.push({ type, data, ...extra, seq: seq++, time: time++ })
  }

  sample.turns.forEach(({ user, assistant }, index) => {
    const turn = index + 1
    add('turn/start', { turn })
    add('user/message', {
      id: `${sample.id}-user-${turn}`,
      role: 'user',
      content: [{ type: 'text', text: user }],
      source: { kind: 'user' },
    }, { surfaceOp: 'append' })
    if (turn === 1) {
      add('session/title', { title: sample.title, messageSeqs: [], source: { kind: 'user' } })
    }
    add('step/start', { turn, step: 1 })
    add('assistant/message', {
      turn,
      step: 1,
      message: {
        id: `${sample.id}-assistant-${turn}`,
        role: 'assistant',
        content: [{ type: 'text', text: assistant }],
        source: { kind: 'model', provider: 'preview-fixture', model: 'deterministic' },
      },
      stream: [
        { type: 'chunk', time: 0, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
        { type: 'text-chunks', time0: 0, index: 0, dt: [], texts: [assistant] },
        { type: 'chunk', time: 0, chunk: { type: 'block-end', index: 0, block: { type: 'text', text: assistant } } },
        { type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: 'stop' } } },
      ],
    }, { surfaceOp: 'append' })
    add('step/end', { turn, step: 1 })
    add('turn/end', { turn, reason: { kind: 'completed' } })
  })

  return events
}
