// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicConfig } from '../../src/shared/types.js'
import { AutoReviewFeedbackPanel, type AutoReviewFeedbackPanelProps } from '../../src/client/panel.js'
import { FeedbackToastView, disposeFeedbackToast } from '../../src/client/toast.js'
import { disposeDeliveryWatch } from '../../src/client/delivery-watch.js'
import type { MatchedApproval } from '../../src/client/select.js'
import { en, type AutoReviewFeedbackKey } from '../../src/client/locales.js'
import { createShortcutHarness, shortcutInput } from './shortcut-harness.js'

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
      key: 'approval:1',
      sessionId: 'session-1',
      toolName: 'probe',
      callId: 'call-1',
      reason: 'Auto review denied tool "probe": irreversible delete of build/',
      displayReason: {
        en: 'Auto review denied this call: irreversible delete of build/',
        zh: 'Auto review 拒绝了此调用：irreversible delete of build/',
      },
      answerable: true,
      answer: vi.fn(async () => {}),
      ...overrides,
    },
    review: { toolName: 'probe', reason: 'irreversible delete of build/' },
  }
}

function renderPanel(overrides: Partial<AutoReviewFeedbackPanelProps> = {}, matched = makeMatched()) {
  const shortcutHarness = createShortcutHarness()
  const props: AutoReviewFeedbackPanelProps = {
    matched,
    config: baseConfig,
    getLocale: () => 'zh-CN',
    resolveReason: reason => reason.en,
    t,
    shortcuts: shortcutHarness.shortcuts,
    toggleSidebar: () => {},
    startSession: () => {},
    ...overrides,
  }
  const view = render(
    <div data-conversation-scroll="">
      <AutoReviewFeedbackPanel {...props} />
      <FeedbackToastView />
    </div>,
  )
  return { ...view, shortcutHarness }
}

function visibleReason(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-auto-review-feedback-reason]')
  if (element === null) throw new Error('visible reviewer reason is missing')
  return element
}

function mockReasonHeight(meter: Element, height: number): void {
  Object.defineProperty(meter, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ height }),
  })
  Object.defineProperty(meter, 'offsetHeight', { configurable: true, value: height })
  ;(meter as HTMLElement).style.lineHeight = '20px'
  act(() => { window.dispatchEvent(new Event('resize')) })
}

function routeFetch(handlers: { translation?: () => Response; note?: () => Response; delivery?: () => Response } = {}) {
  const mock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/translation')) {
      return handlers.translation?.() ?? Response.json({ status: 'ok', text: '删除构建目录', targetLanguage: 'zh-CN' })
    }
    if (url.includes('/note')) {
      return handlers.note?.() ?? Response.json({ ok: true })
    }
    if (url.includes('/delivery')) {
      return handlers.delivery?.() ?? Response.json({ state: 'delivered' })
    }
    return new Response('not found', { status: 404 })
  })
  vi.stubGlobal('fetch', mock)
  return mock
}

beforeEach(() => {
  document.documentElement.dataset.platform = 'Win32'
})

afterEach(() => {
  delete document.documentElement.dataset.platform
  cleanup()
  disposeFeedbackToast()
  disposeDeliveryWatch()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('auto review feedback panel interactions', () => {
  it('submits the note before answering rejected and shows the success toast', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({}, matched)
    await waitFor(() => { expect(visibleReason().textContent).toBe('删除构建目录') })

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'use pnpm clean' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reject and send note' }))

    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
    const noteCall = fetchMock.mock.calls.find(call => String(call[0]).includes('/note'))
    expect(noteCall).toBeDefined()
    const body = JSON.parse(String((noteCall?.[1] as RequestInit | undefined)?.body)) as Record<string, unknown>
    expect(body).toMatchObject({
      sessionId: 'session-1',
      callId: 'call-1',
      note: 'use pnpm clean',
      forward: true,
      locale: 'zh-CN',
    })
    await waitFor(() => { expect(screen.getByText('Rejected; the note was forwarded')).toBeTruthy() })
  })

  it('replaces the success toast with a visible error when delivery fails', async () => {
    const matched = makeMatched()
    routeFetch({ delivery: () => Response.json({ state: 'failed' }) })
    renderPanel({}, matched)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'use pnpm clean' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reject and send note' }))
    await waitFor(() => {
      expect(screen.getByText('Rejection succeeded, but forwarding the note failed; check the Host log')).toBeTruthy()
    })
  })

  it('keeps the card open on a note failure and offers a plain reject fallback', async () => {
    const matched = makeMatched()
    routeFetch({ note: () => Response.json({ code: 'internal-error', message: 'server broke' }, { status: 500 }) })
    renderPanel({}, matched)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'use pnpm clean' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reject and send note' }))

    await waitFor(() => { expect(screen.getByText(/Submission failed/)).toBeTruthy() })
    expect(matched.approval.answer).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Reject without a note' }))
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
  })

  it('allows without submitting a note', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({}, matched)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'discard me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }))
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('allowed-once') })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(false)
  })

  it('does not submit when the user unchecks forwarding and leaves the note empty', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({}, matched)
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(false)
  })

  it('blocks an oversized note and does not answer', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({ config: { ...baseConfig, noteMaxChars: 5 } }, matched)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '123456' } })
    expect(screen.getByText(/The note exceeds 5 characters/)).toBeTruthy()
    const reject = screen.getByRole('button', { name: 'Reject and send note' }) as HTMLButtonElement
    expect(reject.disabled).toBe(true)
    expect(matched.approval.answer).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(false)
  })

  it('forces and locks forwarding under always', () => {
    renderPanel({ config: { ...baseConfig, forwardMode: 'always' } })
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement
    expect(checkbox.checked).toBe(true)
    expect(checkbox.disabled).toBe(true)
    expect(screen.getByText('The reviewer reason will be forwarded verbatim')).toBeTruthy()
  })

  it('disables actions when the pending signal aborts', async () => {
    const controller = new AbortController()
    const matched = makeMatched({ signal: controller.signal })
    renderPanel({}, matched)
    act(() => { controller.abort() })
    await waitFor(() => { expect(screen.getByText('This approval was cancelled')).toBeTruthy() })
    expect((screen.getByRole('button', { name: 'Allow once' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows the translation and can reveal the original', async () => {
    const matched = makeMatched()
    routeFetch()
    renderPanel({}, matched)
    await waitFor(() => { expect(visibleReason().textContent).toBe('删除构建目录') })
    expect(screen.getByRole('img', {
      name: 'The reviewer reason is sent to the current model provider for translation.',
    }).getAttribute('title')).toContain('current model provider')
    fireEvent.click(screen.getByRole('button', { name: 'Show original' }))
    expect(visibleReason().textContent).toBe('irreversible delete of build/')
  })

  it('keeps shortcut keycaps out of the buttons accessible names', () => {
    renderPanel()
    const allow = screen.getByRole('button', { name: 'Allow once' })
    const reject = screen.getByRole('button', { name: 'Reject and send note' })
    expect(allow.getAttribute('aria-keyshortcuts')).toBe('Control+Enter')
    expect(reject.getAttribute('aria-keyshortcuts')).toBe('Alt+Enter')
    expect(allow.textContent).toContain('Ctrl')
    expect(reject.textContent).toContain('Enter')
    expect(reject.textContent).toContain('Alt')
    expect(reject.textContent).not.toContain('Esc')
  })

  it('uses the official strip, scroll body, and action-row structure', () => {
    renderPanel()
    const strip = document.querySelector('.arf-strip')
    expect(strip?.textContent).toContain('Waiting for your decision')
    const body = screen.getByRole('group')
    expect(body.classList.contains('arf-body')).toBe(true)
    expect(body.getAttribute('tabindex')).toBe('0')
    expect(body.textContent).toContain('Auto review denied this call')
    const row = document.querySelector('.arf-action-row')
    expect(row).not.toBeNull()
    expect(row?.contains(screen.getByRole('checkbox'))).toBe(true)
    expect(body.contains(screen.getByRole('checkbox'))).toBe(false)
    expect(row?.contains(screen.getByRole('button', { name: 'Allow once' }))).toBe(true)
  })

  it('shows the original and a failure notice when translation fails', async () => {
    const matched = makeMatched()
    routeFetch({ translation: () => new Response('nope', { status: 500 }) })
    renderPanel({}, matched)
    await waitFor(() => { expect(screen.getByText('Translation failed; showing the original')).toBeTruthy() })
    expect(visibleReason().textContent).toBe('irreversible delete of build/')
  })

  it('allows with Ctrl+Enter while focus is in the card body', async () => {
    const matched = makeMatched()
    renderPanel({}, matched)
    fireEvent.keyDown(screen.getByRole('group'), { key: 'Enter', ctrlKey: true })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('allowed-once') })
  })

  it('allows with Ctrl+Enter while focus is elsewhere in DSH', async () => {
    const matched = makeMatched()
    const { shortcutHarness } = renderPanel({}, matched)
    const { input, consume } = shortcutInput({ gesture: { code: 'Enter', control: true } })
    act(() => { shortcutHarness.emit(input) })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('allowed-once') })
    expect(consume).toHaveBeenCalledOnce()
  })

  it('does not treat plain Enter or Escape as approval decisions on the page', () => {
    const matched = makeMatched()
    const { shortcutHarness } = renderPanel({}, matched)
    const plainEnter = shortcutInput()
    const escape = shortcutInput({ gesture: { code: 'Escape' } })
    act(() => {
      shortcutHarness.emit(plainEnter.input)
      shortcutHarness.emit(escape.input)
    })
    expect(plainEnter.consume).not.toHaveBeenCalled()
    expect(escape.consume).not.toHaveBeenCalled()
    expect(matched.approval.answer).not.toHaveBeenCalled()
  })

  it('does not treat plain Enter or Escape as approval decisions in the card body', () => {
    const matched = makeMatched()
    renderPanel({}, matched)
    const group = screen.getByRole('group')
    fireEvent.keyDown(group, { key: 'Enter' })
    fireEvent.keyDown(group, { key: 'Escape' })
    expect(matched.approval.answer).not.toHaveBeenCalled()
  })

  it('rejects with Alt+Enter from the page and sends the note', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    const { shortcutHarness } = renderPanel({}, matched)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'use pnpm clean' } })
    const { input, consume } = shortcutInput({ gesture: { code: 'Enter', alt: true } })
    act(() => { shortcutHarness.emit(input) })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(true)
    expect(consume).toHaveBeenCalledOnce()
  })

  it('rejects with Alt+Enter from the card body and sends the note', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({}, matched)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'use pnpm clean' } })
    fireEvent.keyDown(screen.getByRole('group'), { key: 'Enter', altKey: true })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(true)
  })

  it('rejects without feedback with Alt+Enter when nothing would be sent', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    const { shortcutHarness } = renderPanel({ config: { ...baseConfig, forwardMode: 'never' } }, matched)
    act(() => { shortcutHarness.emit(shortcutInput({ gesture: { code: 'Enter', alt: true } }).input) })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(false)
  })

  it('uses Command+Enter on Apple platforms and ignores Control+Enter there', async () => {
    document.documentElement.dataset.platform = 'MacIntel'
    const matched = makeMatched()
    const { shortcutHarness } = renderPanel({}, matched)
    act(() => { shortcutHarness.emit(shortcutInput({ gesture: { code: 'Enter', control: true } }).input) })
    expect(matched.approval.answer).not.toHaveBeenCalled()
    const { input, consume } = shortcutInput({ gesture: { code: 'Enter', meta: true } })
    act(() => { shortcutHarness.emit(input) })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('allowed-once') })
    expect(consume).toHaveBeenCalledOnce()
  })

  it('rejects with Option+Enter on Apple platforms', async () => {
    document.documentElement.dataset.platform = 'MacIntel'
    const matched = makeMatched()
    routeFetch()
    const { shortcutHarness } = renderPanel({}, matched)
    act(() => { shortcutHarness.emit(shortcutInput({ gesture: { code: 'Enter', alt: true } }).input) })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
  })

  it('stops answering from the page after the approval is cancelled', async () => {
    const controller = new AbortController()
    const matched = makeMatched({ signal: controller.signal })
    const { shortcutHarness } = renderPanel({}, matched)
    act(() => { controller.abort() })
    await waitFor(() => { expect(screen.getByText('This approval was cancelled')).toBeTruthy() })
    act(() => { shortcutHarness.emit(shortcutInput({ gesture: { code: 'Enter', control: true } }).input) })
    expect(matched.approval.answer).not.toHaveBeenCalled()
  })

  it('leaves page chords to editable fields, terminals, menus, and other controls', () => {
    const matched = makeMatched()
    const { shortcutHarness } = renderPanel({}, matched)
    const button = document.createElement('button')
    document.body.append(button)
    try {
      for (const { input, consume } of [
        shortcutInput({ gesture: { code: 'Enter', control: true }, context: { target: button } }),
        shortcutInput({ gesture: { code: 'Enter', control: true }, context: { region: 'editable' } }),
        shortcutInput({ gesture: { code: 'Enter', control: true }, context: { region: 'terminal' } }),
        shortcutInput({ gesture: { code: 'Enter', control: true }, context: { modal: 'dialog' } }),
        shortcutInput({ gesture: { code: 'Enter', control: true, defaultPrevented: true } }),
        shortcutInput({ gesture: { code: 'Enter', control: true, composing: true } }),
        shortcutInput({ gesture: { code: 'Enter', control: true, repeat: true } }),
        shortcutInput({ gesture: { code: 'Enter', alt: true }, context: { region: 'editable' } }),
        shortcutInput({ gesture: { code: 'Enter', alt: true }, context: { region: 'terminal' } }),
      ]) {
        shortcutHarness.emit(input)
        expect(consume).not.toHaveBeenCalled()
      }
      expect(matched.approval.answer).not.toHaveBeenCalled()
    } finally {
      button.remove()
    }
  })

  it('stops observing page keys when the card unmounts', () => {
    const { shortcutHarness, unmount } = renderPanel()
    expect(shortcutHarness.listeners.size).toBe(1)
    unmount()
    expect(shortcutHarness.listeners.size).toBe(0)
  })

  it('allows with Ctrl+Enter while the note field is focused without submitting the note', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({}, matched)
    const textbox = screen.getByRole('textbox')
    fireEvent.change(textbox, { target: { value: 'use pnpm clean' } })
    fireEvent.keyDown(textbox, { key: 'Enter', ctrlKey: true })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('allowed-once') })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(false)
  })

  it('rejects with Alt+Enter and submits the note while the note field is focused', async () => {
    const matched = makeMatched()
    const fetchMock = routeFetch()
    renderPanel({}, matched)
    const textbox = screen.getByRole('textbox')
    fireEvent.change(textbox, { target: { value: 'use pnpm clean' } })
    fireEvent.keyDown(textbox, { key: 'Enter', altKey: true })
    await waitFor(() => { expect(matched.approval.answer).toHaveBeenCalledWith('rejected') })
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/note'))).toBe(true)
  })

  it('leaves plain Enter in the note field to the textarea', () => {
    const matched = makeMatched()
    routeFetch()
    renderPanel({}, matched)
    const textbox = screen.getByRole('textbox')
    expect(fireEvent.keyDown(textbox, { key: 'Enter' })).toBe(true)
    expect(matched.approval.answer).not.toHaveBeenCalled()
  })

  it('blurs the note field with Escape without rejecting', () => {
    const matched = makeMatched()
    routeFetch()
    renderPanel({}, matched)
    const textbox = screen.getByRole('textbox')
    textbox.focus()
    expect(document.activeElement).toBe(textbox)
    fireEvent.keyDown(textbox, { key: 'Escape' })
    expect(document.activeElement).not.toBe(textbox)
    expect(matched.approval.answer).not.toHaveBeenCalled()
  })

  it('leaves plain Enter on a focused action to the button', () => {
    const matched = makeMatched()
    routeFetch()
    renderPanel({}, matched)
    const allow = screen.getByRole('button', { name: 'Allow once' })
    expect(fireEvent.keyDown(allow, { key: 'Enter' })).toBe(true)
    expect(matched.approval.answer).not.toHaveBeenCalled()
  })

  it('ignores repeated chords and chords while composing', () => {
    const matched = makeMatched()
    routeFetch()
    renderPanel({}, matched)
    const group = screen.getByRole('group')
    fireEvent.keyDown(group, { key: 'Enter', ctrlKey: true, repeat: true })
    fireEvent.compositionStart(group)
    fireEvent.keyDown(group, { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(group, { key: 'Enter', altKey: true })
    expect(matched.approval.answer).not.toHaveBeenCalled()
  })

  it('keeps the note field at three rows and never makes it user-resizable', () => {
    renderPanel()
    const textbox = screen.getByRole('textbox')
    expect(textbox.getAttribute('rows')).toBe('3')
    const counter = document.querySelector('.arf-note-head .arf-counter')
    expect(counter?.textContent).toBe('0 / 2000')
  })

  it('folds the reviewer reason only when it exceeds three rendered lines', () => {
    renderPanel()
    const meter = document.querySelector('.arf-reason-measure')
    if (meter === null) throw new Error('reviewer reason meter is missing')
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()

    mockReasonHeight(meter, 60)
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
    expect(visibleReason().classList.contains('arf-reason-text--clamped')).toBe(false)

    mockReasonHeight(meter, 80)
    const expand = screen.getByRole('button', { name: 'Show more' })
    expect(expand.getAttribute('aria-expanded')).toBe('false')
    expect(expand.getAttribute('aria-controls')).toBe(visibleReason().id)
    expect(visibleReason().classList.contains('arf-reason-text--clamped')).toBe(true)

    fireEvent.click(expand)
    const collapse = screen.getByRole('button', { name: 'Show less' })
    expect(collapse.getAttribute('aria-expanded')).toBe('true')
    expect(visibleReason().classList.contains('arf-reason-text--clamped')).toBe(false)
    expect(visibleReason().textContent).toBe('irreversible delete of build/')

    fireEvent.click(collapse)
    expect(screen.getByRole('button', { name: 'Show more' }).getAttribute('aria-expanded')).toBe('false')
    expect(visibleReason().classList.contains('arf-reason-text--clamped')).toBe(true)
  })

  it('sets the footprint ceiling to most of the actual conversation viewport', () => {
    renderPanel()
    const root = document.querySelector<HTMLElement>('.arf-root')
    const scrollport = document.querySelector<HTMLElement>('[data-conversation-scroll]')
    if (root === null || scrollport === null) throw new Error('card seat is missing')
    let viewportHeight = 1001
    Object.defineProperty(scrollport, 'clientHeight', {
      configurable: true,
      get: () => viewportHeight,
    })

    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(root.style.getPropertyValue('--arf-footprint-max')).toBe('800px')

    viewportHeight = 900
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(root.style.getPropertyValue('--arf-footprint-max')).toBe('720px')
  })

  it('observes conversation viewport changes with ResizeObserver', () => {
    const callbacks = new Map<Element, ResizeObserverCallback>()
    const disconnect = vi.fn()
    class FakeResizeObserver {
      readonly callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) { this.callback = callback }
      observe = (target: Element): void => { callbacks.set(target, this.callback) }
      disconnect = disconnect
      unobserve = vi.fn()
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { unmount } = renderPanel()
    const root = document.querySelector<HTMLElement>('.arf-root')
    const scrollport = document.querySelector<HTMLElement>('[data-conversation-scroll]')
    if (root === null || scrollport === null) throw new Error('card seat is missing')
    const notify = callbacks.get(scrollport)
    expect(notify).toBeTypeOf('function')
    Object.defineProperty(scrollport, 'clientHeight', { configurable: true, value: 1000 })
    act(() => { notify?.([], {} as ResizeObserver) })
    expect(root.style.getPropertyValue('--arf-footprint-max')).toBe('800px')
    unmount()
    expect(disconnect).toHaveBeenCalled()
  })
})
