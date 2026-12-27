// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatSnapshot, UseChat } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { PublicConfig } from '../../src/shared/types.js'
import { AutoReviewFeedbackPanel, type AutoReviewFeedbackPanelProps } from '../../src/client/panel.js'
import { FeedbackToastView, disposeFeedbackToast } from '../../src/client/toast.js'
import { disposeDeliveryWatch } from '../../src/client/delivery-watch.js'
import type { MatchedApproval } from '../../src/client/select.js'
import { en, type AutoReviewFeedbackKey } from '../../src/client/locales.js'
import { createShortcutHarness } from './shortcut-harness.js'

const baseConfig: PublicConfig = {
  protocol: 1,
  enabled: true,
  noteEnabled: true,
  noteForNonReviewApprovals: false,
  noteMaxChars: 2000,
  forwardMode: 'ask',
  defaultForward: true,
  maxForwardChars: 8000,
  targetLanguage: 'ui',
  resolvedTargetLanguage: 'zh-CN',
  showOriginal: true,
  translate: true,
  translateForForward: true,
  annotate: true,
  annotationTimeoutMs: 15000,
  maxAnnotations: 8,
  translationProvider: 'llm',
  translationTimeoutMs: 10000,
  reviewerReasonPattern: '^Auto review denied tool "(?<tool>[^"]+)"(?:: (?<reason>[\\s\\S]+))?$',
}

function t(key: AutoReviewFeedbackKey, params?: Record<string, unknown>): string {
  let text: string = en[key]
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll(`{${name}}`, String(value))
  return text
}

function makeMatched(overrides: Partial<MatchedApproval['approval']> = {}): MatchedApproval {
  return {
    approval: {
      kind: 'approval',
      key: 'approval-command',
      sessionId: 'session-1',
      toolName: 'bash',
      callId: 'call-1',
      reason: 'Auto review denied tool "bash": deletes an existing build directory',
      displayReason: {
        en: 'Auto review denied this call: deletes an existing build directory',
        zh: 'Auto review 拒绝了此调用：deletes an existing build directory',
      },
      answerable: true,
      answer: vi.fn(async () => {}),
      ...overrides,
    },
    review: { toolName: 'bash', reason: 'deletes an existing build directory' },
  }
}

function useChatWithCommand(command: string): UseChat {
  const snapshot = {
    nodes: new Map([['tool-node', {
      kind: 'tool-call',
      data: { root: { callId: 'call-1', phase: 'start', argsRaw: JSON.stringify({ command }) } },
    }]]),
  } as unknown as ChatSnapshot
  return ((selector: (value: ChatSnapshot) => unknown) => selector(snapshot)) as unknown as UseChat
}

interface FetchHandlers {
  readonly annotations?: () => Response
  readonly translation?: () => Response
  readonly note?: () => Response
}

function routeFetch(handlers: FetchHandlers = {}) {
  const mock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/annotations')) {
      return handlers.annotations?.() ?? Response.json({ status: 'ok', annotations: [], targetLanguage: 'zh-CN' })
    }
    if (url.includes('/translation')) {
      return handlers.translation?.() ?? Response.json({ status: 'skipped', targetLanguage: 'zh-CN' })
    }
    if (url.includes('/note')) return handlers.note?.() ?? Response.json({ ok: true })
    if (url.includes('/delivery')) return Response.json({ state: 'delivered' })
    return new Response('not found', { status: 404 })
  })
  vi.stubGlobal('fetch', mock)
  return mock
}

function annotationsResponse(command: string, quotes: readonly string[]): Response {
  return Response.json({
    status: 'ok',
    targetLanguage: 'zh-CN',
    annotations: quotes.map((quote, index) => {
      const start = command.indexOf(quote)
      if (start < 0) throw new Error(`test quote not found: ${quote}`)
      return {
        start,
        end: start + quote.length,
        quote,
        title: `问题 ${index + 1}`,
        note: `这一段的第 ${index + 1} 个问题。`,
      }
    }),
  })
}

function mockRect(
  element: HTMLElement,
  rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
): void {
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: rect.left,
      y: rect.top,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      toJSON: () => ({}),
    } as DOMRect),
  })
}

function renderPanel(overrides: Partial<AutoReviewFeedbackPanelProps> = {}, matched = makeMatched()) {
  const shortcutHarness = createShortcutHarness()
  const props: AutoReviewFeedbackPanelProps = {
    matched,
    config: { ...baseConfig, translate: false },
    getLocale: () => 'zh-CN',
    resolveReason: reason => reason.en,
    t,
    shortcuts: shortcutHarness.shortcuts,
    toggleSidebar: () => {},
    startSession: () => {},
    useChat: useChatWithCommand('echo one'),
    ...overrides,
  }
  const view = render(
    <div data-slot="root">
      <div data-test-frame="">
        <div data-test-center="">
          <div data-conversation-content="">
            <div data-conversation-scroll="">
              <AutoReviewFeedbackPanel {...props} />
              <FeedbackToastView />
            </div>
          </div>
        </div>
      </div>
    </div>,
  )
  mockRect(document.querySelector<HTMLElement>('[data-test-center]')!, { left: 280, top: 0, width: 1160, height: 900 })
  return { ...view, shortcutHarness, matched }
}

beforeEach(() => {
  document.documentElement.dataset.platform = 'Win32'
})

afterEach(() => {
  delete document.documentElement.dataset.platform
  cleanup()
  disposeFeedbackToast()
  disposeDeliveryWatch()
  document.body.style.overflow = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('command inspector card', () => {
  it('renders lossless syntax rows, original line numbers, and anchored annotations', async () => {
    const command = 'echo one && echo two\necho three'
    routeFetch({ annotations: () => annotationsResponse(command, ['echo two']) })
    renderPanel({ config: baseConfig, useChat: useChatWithCommand(command) })
    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => { expect(document.querySelector('.arf-note-card')).not.toBeNull() })

    expect(document.querySelector('.arf-command-code')).toBeNull()
    const lines = [...document.querySelectorAll('.arf-code-line')]
    expect(lines.map(line => line.querySelector('.arf-ln')?.textContent)).toEqual(['1', '2'])
    const reconstructed = lines.map(line => [...line.querySelectorAll('.arf-tok')].map(token => token.textContent).join(''))
    expect(reconstructed).toEqual(command.split('\n'))
    expect(document.querySelector('.arf-note-card')?.textContent).toContain('问题 1')
    expect(document.querySelector('.arf-note-card')?.textContent).toContain('L1')
    expect(document.querySelector('[data-arf-pin="0"]')?.getAttribute('aria-label')).toBe('Locate annotation 1')
    expect(document.querySelector('.arf-code-line--annotated .arf-hit')?.textContent).toBe('echo two1')
  })

  it('frames quoted command strings and explains them in the code blocks section', async () => {
    const command = `ssh host 'echo one; echo two'`
    routeFetch({ annotations: () => annotationsResponse(command, ['echo one', 'echo two']) })
    renderPanel({ useChat: useChatWithCommand(command) })
    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => { expect(document.querySelectorAll('.arf-note-card')).toHaveLength(2) })

    const toggles = [...document.querySelectorAll<HTMLButtonElement>('.arf-stage-bar .arf-explain-toggle')]
    expect(toggles.map(toggle => toggle.textContent)).toEqual(['Nested commands', 'Explain separators'])
    expect(toggles[0]!.getAttribute('aria-checked')).toBe('true')

    const block = document.querySelector<HTMLElement>('[data-arf-code-block="1"]')
    expect(block).not.toBeNull()
    expect(block?.textContent).toContain(`'echo one`)
    expect(block?.textContent).toContain('echo two')
    expect(block?.querySelector('.arf-hit')).not.toBeNull()
    expect(document.querySelectorAll('.arf-code-line')).toHaveLength(1)
    expect(document.querySelector('.arf-ln')?.textContent).toBe('1')
    expect(document.querySelectorAll('.arf-code-gutter .arf-row-gap').length).toBeGreaterThanOrEqual(2)

    const section = document.querySelector<HTMLElement>('.arf-codeblocks')
    expect(section?.textContent).toContain('Code blocks')
    const cardButton = section?.querySelector<HTMLButtonElement>('[data-arf-codeblock-card="1"]')
    expect(cardButton?.textContent).toContain('String command 1')
    expect(cardButton?.textContent).toContain('ssh')
    expect(cardButton?.textContent).toContain('Locate the dashed frame in the command')
    expect(cardButton?.textContent).not.toContain('echo one')

    fireEvent.click(cardButton!)
    expect(document.querySelector('[data-arf-code-block="1"]')?.classList.contains('arf-code-block--active')).toBe(true)
    expect(document.querySelector('[data-arf-codeblock-card="1"]')?.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(toggles[0]!)
    await waitFor(() => { expect(document.querySelector('[data-arf-code-block="1"]')).toBeNull() })
    expect(document.querySelector('.arf-codeblocks')).toBeNull()
    expect(document.querySelector('.arf-code-viewport')?.textContent).toContain(`'echo one`)
  })

  it('uses hover only as a preview; the pinned state changes on click', async () => {
    const command = 'echo one && echo two'
    routeFetch({ annotations: () => annotationsResponse(command, ['echo one', 'echo two']) })
    renderPanel({ config: baseConfig, useChat: useChatWithCommand(command) })
    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => { expect(document.querySelectorAll('.arf-note-card')).toHaveLength(2) })
    const notes = [...document.querySelectorAll<HTMLElement>('.arf-note-card')]
    fireEvent.mouseEnter(notes[1]!)
    expect(notes[1]!.classList.contains('arf-note-card--hovered')).toBe(true)
    expect(notes[0]!.classList.contains('arf-note-card--pinned')).toBe(true)
    expect(document.querySelector('.arf-inspector')?.getAttribute('data-arf-pinned')).toBe('0')

    fireEvent.click(notes[1]!)
    expect(document.querySelector('.arf-inspector')?.getAttribute('data-arf-pinned')).toBe('1')
    expect(notes[1]!.classList.contains('arf-note-card--pinned')).toBe(true)
    expect(notes[1]!.querySelector('.arf-note-quote')?.textContent).toBe('echo two')
  })

  it('folds non-annotated original lines, and the raw view keeps the exact command', async () => {
    const command = 'echo one\necho two\necho three'
    routeFetch({ annotations: () => annotationsResponse(command, ['echo two']) })
    renderPanel({ config: baseConfig, useChat: useChatWithCommand(command) })
    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => { expect(document.querySelector('.arf-note-card')).not.toBeNull() })

    const focusButton = screen.getByRole('button', { name: 'Focus issues' })
    fireEvent.click(focusButton)
    expect(document.querySelectorAll('.arf-code-line--collapsed')).toHaveLength(2)
    expect(document.querySelectorAll('.arf-fold-row')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Show all' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Original view' }))
    expect(document.querySelector('.arf-raw-code')?.textContent).toBe(command)
    fireEvent.click(screen.getByRole('button', { name: 'Formatted view' }))
    expect(document.querySelectorAll('.arf-code-line')).toHaveLength(3)
  })

  it('expands into a floating dialog covering the portrait and collapses with Escape', async () => {
    routeFetch()
    renderPanel({ useChat: useChatWithCommand('echo ok') })
    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    expect(document.querySelector('[data-arf-overlay]')).not.toBeNull()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.querySelector('.arf-card--window')).not.toBeNull()

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(document.querySelector('[data-arf-overlay]')).toBeNull()
    expect(document.body.style.overflow).toBe('')
  })

  it('keeps the fullscreen surface in its host and clears the shared window chrome', async () => {
    routeFetch()
    renderPanel({ useChat: useChatWithCommand('echo ok') })
    const host = document.querySelector('[data-conversation-scroll]') as HTMLElement
    host.setAttribute('data-arf-overlay-host', '')
    mockRect(host, { left: 0, top: 0, width: 1000, height: 800 })
    const rootElement = document.querySelector('.arf-root') as HTMLElement
    rootElement.style.setProperty('--dsh-frame-leading-clearance', '160px')
    rootElement.style.setProperty('--dsh-frame-chrome-top', '36px')

    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => {
      const overlay = document.querySelector<HTMLElement>('[data-arf-overlay]')
      expect(overlay?.style.left).toBe('0px')
      expect(overlay?.style.top).toBe('0px')
      expect(overlay?.style.getPropertyValue('--arf-chrome-inset-left')).toBe('160px')
      expect(overlay?.style.getPropertyValue('--arf-chrome-inset-top')).toBe('36px')
    })
  })

  it('fills the conversation column instead of the slot wrapper around its scroll port', async () => {
    routeFetch()
    renderPanel({ useChat: useChatWithCommand('echo ok') })
    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => {
      const overlay = document.querySelector<HTMLElement>('[data-arf-overlay]')
      expect(overlay?.style.left).toBe('280px')
      expect(overlay?.style.top).toBe('0px')
      expect(overlay?.style.width).toBe('1160px')
      expect(overlay?.style.height).toBe('900px')
    })
  })

  it('animates toward the sidebar track target instead of its live column edge', async () => {
    routeFetch()
    renderPanel({ useChat: useChatWithCommand('echo ok') })
    const frame = document.querySelector<HTMLElement>('[data-test-frame]')!
    frame.setAttribute('data-animating', '')
    frame.style.gridTemplateColumns = '280px minmax(0px, 1fr) minmax(0px, 0px)'
    mockRect(frame, { left: 0, top: 0, width: 1440, height: 900 })
    const center = document.querySelector<HTMLElement>('[data-test-center]')!
    mockRect(center, { left: 56, top: 0, width: 1384, height: 900 })

    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => {
      const overlay = document.querySelector<HTMLElement>('[data-arf-overlay]')
      expect(overlay?.style.left).toBe('280px')
      expect(overlay?.style.width).toBe('1160px')
      expect(overlay?.style.transition).toContain('left var(--ds-transition-duration-slow)')
    })
  })

  it('keeps DSH window-chrome controls above the inspector while the sidebar is collapsed', async () => {
    routeFetch()
    const { container } = renderPanel({ useChat: useChatWithCommand('echo ok') })
    const frame = document.querySelector<HTMLElement>('[data-test-frame]')!
    frame.setAttribute('data-sidebar-collapsed', '')
    mockRect(frame, { left: 0, top: 0, width: 1440, height: 900 })
    const center = document.querySelector<HTMLElement>('[data-test-center]')!
    mockRect(center, { left: 0, top: 0, width: 1440, height: 900 })
    const rootElement = document.querySelector('.arf-root') as HTMLElement
    rootElement.style.setProperty('--dsh-frame-leading-clearance', '160px')
    const leading = document.createElement('div')
    leading.setAttribute('data-shell-leading', '')
    container.appendChild(leading)

    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => {
      const overlay = document.querySelector<HTMLElement>('[data-arf-overlay]')
      expect(overlay?.style.left).toBe('0px')
      expect(overlay?.style.width).toBe('1440px')
      expect(overlay?.style.getPropertyValue('--arf-chrome-inset-left')).toBe('160px')
      expect(leading.style.zIndex).toBe('2147483001')
    })
    expect(screen.queryByRole('button', { name: 'Open sidebar' })).toBeNull()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => { expect(document.querySelector('[data-arf-overlay]')).toBeNull() })
    expect(leading.style.zIndex).toBe('')
  })

  it('fills the window and draws the sidebar and New Session actions when the sidebar keeps only a rail', async () => {
    routeFetch()
    const toggleSidebar = vi.fn()
    const startSession = vi.fn()
    renderPanel({ useChat: useChatWithCommand('echo ok'), toggleSidebar, startSession })
    const frame = document.querySelector<HTMLElement>('[data-test-frame]')!
    frame.setAttribute('data-sidebar-collapsed', '')
    mockRect(frame, { left: 0, top: 0, width: 1440, height: 900 })
    const center = document.querySelector<HTMLElement>('[data-test-center]')!
    mockRect(center, { left: 56, top: 0, width: 1384, height: 900 })

    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => {
      const overlay = document.querySelector<HTMLElement>('[data-arf-overlay]')
      expect(overlay?.style.left).toBe('0px')
      expect(overlay?.style.width).toBe('1440px')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open sidebar' }))
    fireEvent.click(screen.getByRole('button', { name: 'New session' }))
    expect(toggleSidebar).toHaveBeenCalledTimes(1)
    expect(startSession).toHaveBeenCalledTimes(1)
  })

  it('lets an open sidebar drawer paint over the inspector instead of raising its chrome', async () => {
    routeFetch()
    const { container } = renderPanel({ useChat: useChatWithCommand('echo ok') })
    const frame = document.querySelector<HTMLElement>('[data-test-frame]')!
    frame.setAttribute('data-sidebar-drawer', '')
    const center = document.querySelector<HTMLElement>('[data-test-center]')!
    mockRect(center, { left: 0, top: 0, width: 800, height: 900 })
    const leading = document.createElement('div')
    leading.setAttribute('data-shell-leading', '')
    container.appendChild(leading)

    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => {
      const overlay = document.querySelector<HTMLElement>('[data-arf-overlay]')
      expect(overlay?.style.zIndex).toBe('60')
      expect(leading.style.zIndex).toBe('')
    })
  })

  it('keeps the note and reject flow working from the inspector card', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({ useChat: useChatWithCommand('echo ok') }, matched)
    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => { expect(document.querySelector('.arf-inspector')).not.toBeNull() })
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'use pnpm clean' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reject and send note' }))

    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
    const noteCall = fetchMock.mock.calls.find(call => String(call[0]).includes('/note'))
    expect(noteCall).toBeDefined()
    const body = JSON.parse(String((noteCall?.[1] as RequestInit | undefined)?.body)) as Record<string, unknown>
    expect(body).toMatchObject({ sessionId: 'session-1', callId: 'call-1', note: 'use pnpm clean', forward: true, locale: 'zh-CN' })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/annotations'))).toBe(true)
  })

  it('keeps annotations lazy and keeps the rail stable while explaining separators', async () => {
    const command = 'echo one && echo two'
    const fetchMock = routeFetch({ annotations: () => annotationsResponse(command, ['echo one', 'echo two']) })
    renderPanel({ useChat: useChatWithCommand(command) })

    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/annotations'))).toBe(false)
    expect(screen.getByRole('button', { name: 'Allow once' })).toBeTruthy()
    expect(screen.getByRole('textbox')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Full-screen inspect' }))
    await waitFor(() => { expect(document.querySelectorAll('.arf-note-card')).toHaveLength(2) })
    const notes = [...document.querySelectorAll('.arf-note-card')]
    const callsAfterOpen = fetchMock.mock.calls.filter(call => String(call[0]).includes('/annotations')).length

    fireEvent.click(screen.getByRole('switch', { name: 'Explain separators' }))
    const operator = document.querySelector<HTMLButtonElement>('.arf-opbtn')
    expect(operator?.textContent).toBe('&&')
    expect(document.querySelectorAll('.arf-note-card')[0]).toBe(notes[0])
    expect(document.querySelectorAll('.arf-note-card')[1]).toBe(notes[1])
    expect(fetchMock.mock.calls.filter(call => String(call[0]).includes('/annotations')).length).toBe(callsAfterOpen)

    fireEvent.mouseEnter(operator!)
    expect(screen.getByRole('tooltip').textContent).toContain('&&')
  })
})
