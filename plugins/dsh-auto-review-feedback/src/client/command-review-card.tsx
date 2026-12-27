/** Interactive shell command inspector for Auto review denials. */
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import type { AnnotationView, ReviewAnnotation, TranslationView } from '../shared/types.js'
import type { AutoReviewFeedbackPanelProps } from './panel.js'
import { fetchAnnotations, fetchTranslation, submitNote } from './api.js'
import { showFeedbackToast } from './toast.js'
import { watchDelivery } from './delivery-watch.js'
import { approvalShortcutAction, approvalShortcutHint, type ApprovalShortcutHint } from './shortcuts.js'
import { globalApprovalShortcut } from './global-shortcuts.js'
import { exceedsLineLimit, footprintHeight, resolveLineHeight } from './layout.js'
import { forwardForced, forwardVisible, initialForward } from './select.js'
import {
  buildCommandStringView,
  extractCommandStrings,
  layoutShell,
  mapCommandStringAnnotations,
  type ShellCommandString,
  type ShellLayoutLine,
  type ShellCommandStringMarker,
  type ShellTokenKind,
  type ShellViewAnnotation,
  type VisualRow,
} from './shell.js'
import { lineNumberAtOffset } from '../shared/annotations.js'

/** Use layout timing in the browser without warning during SSR tests. */
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

type TranslationState =
  | { readonly status: 'idle' | 'loading' | 'skipped' | 'failed' }
  | { readonly status: 'ok'; readonly text: string; readonly targetLanguage: string }

type AnnotationState =
  | { readonly status: 'idle' | 'loading' | 'skipped' | 'failed' }
  | { readonly status: 'ok'; readonly annotations: readonly ReviewAnnotation[] }

interface SubmitError {
  readonly code: string
  readonly message: string
}

interface RowPiece {
  readonly start: number
  readonly end: number
  readonly kind: ShellTokenKind
  readonly note: number | undefined
  readonly card: number | undefined
}

const EMPTY_ANNOTATIONS: readonly ReviewAnnotation[] = []
const REASON_LINE_LIMIT = 3
const FALLBACK_WIDTH = 560
const CODE_GUTTER_WIDTH = 44
const CODE_RIGHT_PADDING = 10
const CODE_PIN_RESERVE = 28
const CODE_SAFETY = 8

/** Match DSH's sidebar track transition while the overlay changes columns. */
const OVERLAY_SIDEBAR_TRANSITION = [
  'left', 'top', 'width', 'height',
].map(property => `${property} var(--ds-transition-duration-slow) var(--ds-ease-in-out)`).join(', ')

/** Read the frame's target first grid track, which is the settled sidebar width. */
function overlaySidebarWidth(frame: HTMLElement): number | null {
  const match = /^(\d+(?:\.\d+)?)px/.exec(frame.style.gridTemplateColumns.trim())
  if (match === null) return null
  const value = Number.parseFloat(match[1] ?? '')
  return Number.isFinite(value) && value >= 0 ? value : null
}

interface OverlayGeometry {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  readonly insetLeft: number
  readonly insetTop: number
  readonly drawerOpen: boolean
  readonly fallbackChrome: boolean
  readonly animating: boolean
}

interface OverlayHosts {
  readonly frame: HTMLElement | null
  readonly column: HTMLElement
  readonly explicit: boolean
}

/**
 * Resolve the column that owns the conversation. DSH wraps the conversation
 * card in zero-size slot elements, so the scroll port's parent is not a
 * usable host; walk the renderer's root frame to the center column instead.
 */
function resolveOverlayHosts(element: HTMLElement): OverlayHosts | null {
  const explicit = element.closest<HTMLElement>('[data-arf-overlay-host]')
  const content = element.closest<HTMLElement>('[data-conversation-content]')
  const fallback = content ?? element.closest<HTMLElement>('[data-conversation-scroll]')?.parentElement ?? null
  let frame: HTMLElement | null = null
  let column: HTMLElement | null = null
  if (fallback !== null) {
    const rootSlot = fallback.closest<HTMLElement>('[data-slot="root"]')
    if (rootSlot !== null) {
      let candidate = fallback
      while (candidate.parentElement !== null && candidate.parentElement !== rootSlot) candidate = candidate.parentElement
      if (candidate.parentElement === rootSlot) {
        frame = candidate
        let center = fallback
        while (center.parentElement !== null && center.parentElement !== frame) center = center.parentElement
        if (center.parentElement === frame) column = center
      }
    }
  }
  if (explicit !== null) return { frame, column: explicit, explicit: true }
  const resolved = column ?? fallback
  if (resolved === null) return null
  return { frame, column: resolved, explicit: false }
}

function noteId(key: string): string {
  return `auto-review-feedback-note-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`
}

function formatError(error: SubmitError, config: AutoReviewFeedbackPanelProps['config'], t: AutoReviewFeedbackPanelProps['t']): string {
  switch (error.code) {
    case 'note-too-long':
      return t('noteTooLong', { max: String(config.noteMaxChars) })
    case 'note-disabled':
      return t('error.noteDisabled')
    case 'approval-not-pending':
      return t('alreadySettled')
    case 'network':
      return t('submitFailed', { message: t('error.network') })
    default:
      return t('submitFailed', { message: error.message === '' ? t('error.unknown') : error.message })
  }
}

function tokenClassName(kind: ShellTokenKind): string {
  switch (kind) {
    case 'command': return 'arf-tok arf-tok-cmd'
    case 'option': return 'arf-tok arf-tok-opt'
    case 'string':
    case 'heredoc': return 'arf-tok arf-tok-str'
    case 'operator': return 'arf-tok arf-tok-op'
    case 'variable': return 'arf-tok arf-tok-var'
    case 'comment': return 'arf-tok arf-tok-comment'
    default: return 'arf-tok'
  }
}

function renderInlineCode(text: string): ReactNode[] {
  const pieces = text.split(/(`[^`\n]+`)/g)
  return pieces.map((piece, index) => {
    if (piece.length >= 2 && piece.startsWith('`') && piece.endsWith('`')) {
      return <code key={index}>{piece.slice(1, -1)}</code>
    }
    return <span key={index}>{piece}</span>
  })
}

function fallbackMeasure(value: string): number {
  return Array.from(value).length * 7.8
}

function layoutSignature(lines: readonly ShellLayoutLine[]): string {
  return lines.map(line => `${line.text.length}/${line.rows.map(row => `${row.start}-${row.end}@${row.indent}`).join(',')}`).join('|')
}

interface ShellLayoutMetrics {
  readonly layout: readonly ShellLayoutLine[]
  readonly maxContent: number
  readonly measure: (value: string) => number
}

/** Measure and wrap a command inside the actual code viewport. */
function useShellLayout(
  command: string,
  viewport: RefObject<HTMLDivElement | null>,
  expanded: boolean,
): ShellLayoutMetrics {
  const [metrics, setMetrics] = useState<ShellLayoutMetrics>(() => ({
    layout: layoutShell(command, FALLBACK_WIDTH, fallbackMeasure),
    maxContent: FALLBACK_WIDTH,
    measure: fallbackMeasure,
  }))
  const signature = useRef('')
  useClientLayoutEffect(() => {
    const element = viewport.current
    if (element === null) return
    const compute = (): void => {
      const measured = element.clientWidth > 0 ? element.clientWidth : FALLBACK_WIDTH
      const maxContent = Math.max(
        96,
        measured - CODE_GUTTER_WIDTH - CODE_RIGHT_PADDING - CODE_PIN_RESERVE - CODE_SAFETY,
      )
      let measure: (value: string) => number = fallbackMeasure
      if (element.clientWidth > 0) {
        try {
          const canvas = document.createElement('canvas')
          const context = canvas.getContext('2d')
          if (context !== null) {
            const style = window.getComputedStyle(element)
            context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
            const cache = new Map<string, number>()
            measure = (value: string): number => {
              const known = cache.get(value)
              if (known !== undefined) return known
              const width = context.measureText(value).width
              cache.set(value, width)
              return width
            }
          }
        } catch {
          measure = fallbackMeasure
        }
      }
      const next = layoutShell(command, maxContent, measure)
      const nextSignature = `${maxContent}/${layoutSignature(next)}`
      if (nextSignature !== signature.current) {
        signature.current = nextSignature
        setMetrics({ layout: next, maxContent, measure })
      }
    }
    compute()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', compute)
      return () => { window.removeEventListener('resize', compute) }
    }
    const observer = new ResizeObserver(compute)
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [command, expanded, viewport])
  return metrics
}

/** Split one visual row at token styles and annotation boundaries without changing its text. */
function rowPieces(
  line: ShellLayoutLine,
  row: VisualRow,
  annotations: readonly ShellViewAnnotation[],
  markers: readonly ShellCommandStringMarker[],
): RowPiece[] {
  if (row.end <= row.start) return []
  const cuts = new Set<number>([row.start, row.end])
  for (const token of line.tokens) {
    const start = Math.max(row.start, token.start)
    const end = Math.min(row.end, token.end)
    if (end > start) {
      cuts.add(start)
      cuts.add(end)
    }
  }
  for (const annotation of annotations) {
    const start = annotation.start - line.start
    const end = annotation.end - line.start
    const overlapStart = Math.max(row.start, start)
    const overlapEnd = Math.min(row.end, end)
    if (overlapEnd <= overlapStart) continue
    cuts.add(overlapStart)
    cuts.add(overlapEnd)
  }
  for (const marker of markers) {
    const start = marker.start - line.start
    const end = marker.end - line.start
    const overlapStart = Math.max(row.start, start)
    const overlapEnd = Math.min(row.end, end)
    if (overlapEnd <= overlapStart) continue
    cuts.add(overlapStart)
    cuts.add(overlapEnd)
  }
  const sorted = [...cuts].sort((left, right) => left - right)
  const pieces: RowPiece[] = []
  for (let index = 0; index + 1 < sorted.length; index += 1) {
    const start = sorted[index]!
    const end = sorted[index + 1]!
    if (end <= start) continue
    let kind: ShellTokenKind = 'plain'
    for (const token of line.tokens) {
      if (start >= token.start && start < token.end) {
        kind = token.kind
        break
      }
    }
    let note: number | undefined
    for (const annotation of annotations) {
      if (annotation.start <= line.start + start && line.start + end <= annotation.end) {
        note = annotation.index
        break
      }
    }
    let card: number | undefined
    for (const marker of markers) {
      if (marker.start - line.start <= start && line.start + end <= marker.end) {
        card = marker.id
        note = undefined
        break
      }
    }
    const previous = pieces[pieces.length - 1]
    if (previous !== undefined && previous.end === start && previous.kind === kind && previous.note === note && previous.card === card) {
      pieces[pieces.length - 1] = { ...previous, end }
    } else {
      pieces.push({ start, end, kind, note, card })
    }
  }
  return pieces
}

function lineHasAnnotation(line: ShellLayoutLine, annotations: readonly ShellViewAnnotation[]): boolean {
  if (line.end === line.start) return false
  return annotations.some(annotation => annotation.start < line.end && annotation.end > line.start)
}

/** Small inline SVG icons for the inspector controls. */
function FocusIcon(): ReactNode {
  return <svg className="arf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V6a2 2 0 0 1 2-2h3"/><path d="M20 9V6a2 2 0 0 0-2-2h-3"/><path d="M4 15v3a2 2 0 0 0 2 2h3"/><path d="M20 15v3a2 2 0 0 1-2 2h-3"/><circle cx="12" cy="12" r="2.2"/></svg>
}

function FullscreenIcon(): ReactNode {
  return <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M21 16v5h-5" /></svg>
}

function ExitFullscreenIcon(): ReactNode {
  return <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 3 3 9M15 21l6-6M21 9l-6-6M3 15l6 6" /></svg>
}

function SidebarIcon(): ReactNode {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
      <path vectorEffect="non-scaling-stroke" d="M13.5 1.5H2.5C1.94772 1.5 1.5 1.94772 1.5 2.5V13.5C1.5 14.0523 1.94772 14.5 2.5 14.5H13.5C14.0523 14.5 14.5 14.0523 14.5 13.5V2.5C14.5 1.94772 14.0523 1.5 13.5 1.5Z" />
      <path vectorEffect="non-scaling-stroke" d="M5.5 1.5V14.5" />
    </svg>
  )
}

function NewSessionIcon(): ReactNode {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
      <path vectorEffect="non-scaling-stroke" d="M2.37091 11.2501C1.58745 9.89288 1.32067 8.29835 1.61969 6.76006C1.91872 5.22177 2.76342 3.8433 3.99826 2.87846C5.2331 1.91362 6.77494 1.42737 8.33988 1.50925C9.90482 1.59113 11.3875 2.23562 12.5149 3.32406C13.6425 4.41269 14.3387 5.87206 14.4754 7.4334C14.612 8.99474 14.18 10.5529 13.2587 11.8209C12.3375 13.0888 10.9891 13.9813 9.46194 14.3337C8.18691 14.628 6.85895 14.5294 5.64989 14.0605C5.1712 13.8748 4.76962 13.4932 4.26534 13.3967C3.67413 13.2835 2.95257 13.5598 2.03794 14.3337" />
      <path vectorEffect="non-scaling-stroke" d="M8 5V11" />
      <path vectorEffect="non-scaling-stroke" d="M5 8H11" />
    </svg>
  )
}

function ShortcutHint({ hint }: { readonly hint: ApprovalShortcutHint }): ReactNode {
  return (
    <span className="arf-shortcut" aria-hidden="true">
      {hint.keys.map((key, index) => (
        <kbd key={index} className={key === '+' ? 'arf-shortcut-separator' : undefined}>{key}</kbd>
      ))}
    </span>
  )
}

/** Props consumed by the command inspector. */
export interface CommandReviewCardProps extends AutoReviewFeedbackPanelProps {
  readonly command: string
}

/**
 * Render the interactive command inspector, its annotations and approval decisions.
 * @param props - matched approval, shell command and injected card helpers.
 * @returns the inspector card.
 */
export function CommandReviewCard(props: CommandReviewCardProps): ReactNode {
  const { approval, review } = props.matched
  const { config, t } = props
  const annotationEnabled = config.annotate !== false
  const [busy, setBusy] = useState<'allow' | 'reject' | null>(null)
  const [note, setNote] = useState('')
  const [forward, setForward] = useState(() => initialForward(config))
  const [error, setError] = useState<SubmitError | null>(null)
  const [translation, setTranslation] = useState<TranslationState>({ status: 'idle' })
  const [showOriginalText, setShowOriginalText] = useState(false)
  const [reasonExpanded, setReasonExpanded] = useState(false)
  const [reasonOverflow, setReasonOverflow] = useState(false)
  const [annotationsState, setAnnotationsState] = useState<AnnotationState>(() => annotationEnabled ? { status: 'idle' } : { status: 'skipped' })
  const [pinned, setPinned] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const [focusMode, setFocusMode] = useState(false)
  const [rawMode, setRawMode] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [commandCards, setCommandCards] = useState(true)
  const [collapsedCards, setCollapsedCards] = useState<ReadonlySet<number>>(() => new Set())
  const [explainOperators, setExplainOperators] = useState(false)
  const [operatorHint, setOperatorHint] = useState<{ readonly text: string; readonly left: number; readonly top: number; readonly below: boolean } | null>(null)
  const [overlayRect, setOverlayRect] = useState<OverlayGeometry | null>(null)
  const [aborted, setAborted] = useState(approval.signal?.aborted === true)
  const [settled, setSettled] = useState(!approval.answerable)
  const root = useRef<HTMLDivElement | null>(null)
  const inspectorRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const reasonMeter = useRef<HTMLDivElement | null>(null)
  const reasonId = useId()
  const composing = useRef(false)
  const compositionEnded = useRef(false)
  const annotationId = useId()
  const prefersReducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : true

  const annotationList = annotationsState.status === 'ok' ? annotationsState.annotations : EMPTY_ANNOTATIONS
  const commandStrings = extractCommandStrings(props.command)
  const rootCommandStrings = commandStrings.filter(commandString => commandString.parent === null)
  const cardsActive = commandCards && rootCommandStrings.length > 0
  const commandStringById = new Map(commandStrings.map(commandString => [commandString.id, commandString]))
  const cardLabel = (commandString: ShellCommandString): string =>
    t('review.commandCardChip', { index: String(commandString.id) })
  const mainView = cardsActive
    ? buildCommandStringView(props.command, 0, commandStrings, null, cardLabel)
    : undefined
  const { layout, maxContent, measure } = useShellLayout(mainView?.text ?? props.command, viewportRef, expanded)
  const mainAnnotations: readonly ShellViewAnnotation[] = mainView === undefined
    ? annotationList.map((annotation, index) => ({ start: annotation.start, end: annotation.end, index }))
    : mapCommandStringAnnotations(annotationList, 0, props.command.length, rootCommandStrings, mainView.replacements)
  const mainMarkers = mainView?.markers ?? []
  const annotationCount = annotationList.length
  const pinnedIndex = annotationCount === 0 ? 0 : Math.min(pinned, annotationCount - 1)
  const canForward = forwardVisible(config, props.matched)
  const forced = forwardForced(config)
  const noteVisible = config.noteEnabled
  const noteTooLong = note.length > config.noteMaxChars
  const editable = busy === null && !aborted && !settled && approval.answerable
  const annotating = annotationsState.status === 'loading' || annotationsState.status === 'idle'

  useClientLayoutEffect(() => {
    const element = root.current
    if (element === null) return
    const scrollport = element.closest<HTMLElement>('[data-conversation-scroll]')
    if (scrollport === null) return
    const update = (): void => {
      const height = scrollport.clientHeight > 0 ? scrollport.clientHeight : scrollport.getBoundingClientRect().height
      if (height <= 0) return
      element.style.setProperty('--arf-footprint-max', `${footprintHeight(height)}px`)
    }
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => { window.removeEventListener('resize', update) }
    }
    const observer = new ResizeObserver(update)
    observer.observe(scrollport)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    const signal = approval.signal
    if (signal === undefined) return
    const onAbort = (): void => {
      setAborted(true)
      setBusy(null)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
    return () => { signal.removeEventListener('abort', onAbort) }
  }, [approval.signal])

  useEffect(() => {
    setPinned(0)
    setHover(null)
    setFocusMode(false)
    setRawMode(false)
    setExpanded(false)
    setCollapsedCards(new Set())
  }, [approval.key])

  const reviewerReason = review?.reason
  const translationEnabled = config.translate && config.translationProvider !== 'off'
  useEffect(() => {
    if (reviewerReason === undefined || !translationEnabled) {
      setTranslation({ status: 'skipped' })
      return
    }
    let cancelled = false
    setTranslation({ status: 'loading' })
    void fetchTranslation(
      approval.sessionId,
      approval.callId ?? '',
      props.getLocale(),
      config.translationTimeoutMs + 2000,
    ).then((view: TranslationView | undefined) => {
      if (cancelled) return
      if (view === undefined) {
        setTranslation({ status: 'failed' })
        return
      }
      setTranslation(view.status === 'ok'
        ? { status: 'ok', text: view.text, targetLanguage: view.targetLanguage }
        : { status: view.status })
    }).catch(() => {
      if (!cancelled) setTranslation({ status: 'failed' })
    })
    return () => { cancelled = true }
  }, [
    approval.key,
    approval.sessionId,
    approval.callId,
    reviewerReason,
    translationEnabled,
    config.translationTimeoutMs,
    props.getLocale,
  ])

  useEffect(() => {
    if (!annotationEnabled) {
      setAnnotationsState({ status: 'skipped' })
      return
    }
    if (!expanded) {
      setAnnotationsState({ status: 'idle' })
      setPinned(0)
      setHover(null)
      return
    }
    let cancelled = false
    setAnnotationsState({ status: 'loading' })
    void fetchAnnotations(
      approval.sessionId,
      approval.callId ?? '',
      props.getLocale(),
      config.annotationTimeoutMs + 2000,
    ).then((view: AnnotationView | undefined) => {
      if (cancelled) return
      if (view === undefined) {
        setAnnotationsState({ status: 'failed' })
        return
      }
      setAnnotationsState(view.status === 'ok'
        ? { status: 'ok', annotations: view.annotations }
        : { status: view.status })
      setPinned(0)
      setHover(null)
    }).catch(() => {
      if (!cancelled) setAnnotationsState({ status: 'failed' })
    })
    return () => { cancelled = true }
  }, [
    approval.key,
    approval.sessionId,
    approval.callId,
    annotationEnabled,
    expanded,
    props.command,
    reviewerReason,
    config.annotationTimeoutMs,
    props.getLocale,
  ])

  const original = reviewerReason
  const translated = translation.status === 'ok' && translation.text.trim() !== '' ? translation.text : undefined
  const showingOriginal = showOriginalText || translated === undefined
  const plainReason = approval.displayReason !== undefined
    ? props.resolveReason(approval.displayReason)
    : approval.reason
  const displayedReason = review === null
    ? plainReason ?? t('reviewerMissing')
    : original !== undefined && original !== ''
      ? showingOriginal ? original : translated ?? original
      : t('reviewerMissing')

  useClientLayoutEffect(() => {
    setReasonExpanded(expanded)
  }, [displayedReason, approval.key, expanded])

  useClientLayoutEffect(() => {
    if (!expanded || typeof window === 'undefined') {
      setOverlayRect(null)
      return
    }
    const element = root.current
    if (element === null) {
      setOverlayRect(null)
      return
    }
    const hosts = resolveOverlayHosts(element)
    if (hosts === null) {
      setOverlayRect(null)
      return
    }
    let raisedLeading: HTMLElement | null = null
    const setRaisedLeading = (next: HTMLElement | null): void => {
      if (raisedLeading !== null && raisedLeading !== next) {
        raisedLeading.style.removeProperty('z-index')
        raisedLeading = null
      }
      if (next !== null) {
        raisedLeading = next
        next.style.setProperty('z-index', '2147483001')
      }
    }
    const update = (): void => {
      const columnRect = hosts.column.getBoundingClientRect()
      if (columnRect.width <= 0 || columnRect.height <= 0) {
        setOverlayRect(null)
        return
      }
      const sidebarCollapsed = hosts.frame?.hasAttribute('data-sidebar-collapsed') === true
      const drawerOpen = hosts.frame?.hasAttribute('data-sidebar-drawer') === true && !sidebarCollapsed
      const animating = hosts.frame?.hasAttribute('data-animating') === true
      const columnRight = columnRect.left + columnRect.width
      let left = columnRect.left
      let width = columnRect.width
      if (!hosts.explicit && hosts.frame !== null) {
        const frameRect = hosts.frame.getBoundingClientRect()
        if (sidebarCollapsed) {
          left = frameRect.left
          width = Math.max(0, columnRight - left)
        } else {
          const targetSidebar = overlaySidebarWidth(hosts.frame)
          if (targetSidebar !== null) {
            left = frameRect.left + targetSidebar
            width = Math.max(0, columnRight - left)
          }
        }
      }
      if (width <= 0) {
        setOverlayRect(null)
        return
      }
      // Keep the full-screen surface under the window chrome while its text
      // clears the macOS traffic-light band and the Windows caption row.
      const computed = window.getComputedStyle(element)
      const readInset = (name: string): number => {
        const value = Number.parseFloat(computed.getPropertyValue(name))
        return Number.isFinite(value) && value > 0 ? value : 0
      }
      const sharedLeft = readInset('--dsh-frame-leading-clearance')
      const sharedTop = readInset('--dsh-frame-chrome-top')
      const leading = document.querySelector<HTMLElement>('[data-shell-leading]')
      // DSH's own sidebar opener and New Session controls are the only chrome
      // that may stay above the inspector. If the sidebar keeps a rail, its
      // controls are covered and the inspector draws the same two actions.
      setRaisedLeading(drawerOpen ? null : leading)
      const fallbackChrome = !hosts.explicit
        && sidebarCollapsed
        && leading === null
        && !document.documentElement.hasAttribute('data-windows-titlebar')
      setOverlayRect({
        left,
        top: columnRect.top,
        width,
        height: columnRect.height,
        insetLeft: Math.max(0, sharedLeft - left),
        insetTop: Math.max(0, sharedTop - columnRect.top),
        drawerOpen,
        fallbackChrome,
        animating,
      })
    }
    update()
    window.addEventListener('resize', update)
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    resizeObserver?.observe(hosts.column)
    if (hosts.frame !== null) resizeObserver?.observe(hosts.frame)
    // Sidebar visibility lives on the frame; native fullscreen lives on the
    // document element. Both change the safe insets without resizing the host.
    const attributeObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(update)
    attributeObserver?.observe(document.documentElement, {
      attributes: true,
      subtree: true,
      attributeFilter: ['data-sidebar-collapsed', 'data-sidebar-drawer', 'data-sidebar-instant', 'data-animating', 'data-fullscreen'],
    })
    return () => {
      setRaisedLeading(null)
      resizeObserver?.disconnect()
      attributeObserver?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [expanded])

  useClientLayoutEffect(() => {
    const meter = reasonMeter.current
    if (meter === null) return
    const measure = (): void => {
      const computed = window.getComputedStyle(meter)
      const lineHeight = resolveLineHeight(computed.lineHeight, computed.fontSize)
      const rectHeight = meter.getBoundingClientRect().height
      const renderedHeight = rectHeight > 0 ? rectHeight : meter.offsetHeight
      const overflowing = exceedsLineLimit(renderedHeight, lineHeight, REASON_LINE_LIMIT)
      setReasonOverflow(overflowing)
      if (!overflowing) setReasonExpanded(false)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => { window.removeEventListener('resize', measure) }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(meter)
    return () => { observer.disconnect() }
  }, [displayedReason, approval.key, expanded])

  const allow = async (): Promise<void> => {
    if (!editable) return
    setBusy('allow')
    setError(null)
    try {
      await approval.answer('allowed-once')
      setSettled(true)
      setExpanded(false)
    } catch {
      setError({ code: 'approval-not-pending', message: '' })
      setSettled(!approval.answerable)
    } finally {
      setBusy(null)
    }
  }

  const rejectWithoutNote = async (): Promise<void> => {
    if (!editable) return
    setBusy('reject')
    setError(null)
    try {
      await approval.answer('rejected')
      setSettled(true)
    } catch {
      setError({ code: 'approval-not-pending', message: '' })
      setSettled(!approval.answerable)
    } finally {
      setBusy(null)
    }
  }

  const reject = async (withNote: boolean): Promise<void> => {
    if (!editable || noteTooLong) return
    setBusy('reject')
    setError(null)
    const noteText = withNote && noteVisible ? note : ''
    const forwardChoice = withNote && canForward && forward
    const feedbackSent = noteText.trim() !== '' || forwardChoice
    try {
      if (feedbackSent) {
        const result = await submitNote({
          sessionId: approval.sessionId,
          callId: approval.callId ?? '',
          note: noteText,
          forward: forwardChoice,
          locale: props.getLocale(),
        })
        if (!result.ok) {
          setError({ code: result.code, message: result.message })
          return
        }
      }
      await approval.answer('rejected')
      setSettled(true)
      if (feedbackSent) {
        showFeedbackToast(t('feedbackSent'))
        if (approval.callId !== undefined) watchDelivery(approval.sessionId, approval.callId, t)
      }
    } catch {
      setError({ code: 'approval-not-pending', message: '' })
      setSettled(!approval.answerable)
    } finally {
      setBusy(null)
    }
  }

  const sendsWithNote = (noteVisible && note.trim() !== '') || (canForward && forward)
  const shortcutState = useRef({ editable, allow, reject })
  shortcutState.current = { editable, allow, reject }
  useEffect(() => props.shortcuts.observeFixedInput((input) => {
    if (input.type !== 'keydown') return
    const state = shortcutState.current
    const match = globalApprovalShortcut(input, state)
    if (match === null) return
    input.consume()
    if (match.action === 'allow') void state.allow()
    else void state.reject(true)
  }), [props.shortcuts])

  const keydown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented) return
    const target = event.target as HTMLElement
    const inEditable = target.closest('textarea, input, select, [contenteditable="true"], [contenteditable=""]') !== null
    const action = event.key === 'Enter'
      ? approvalShortcutAction({ meta: event.metaKey, control: event.ctrlKey, alt: event.altKey, shift: event.shiftKey })
      : null
    if (action !== null) {
      if (!editable) return
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat || composing.current || compositionEnded.current || event.nativeEvent.isComposing || event.keyCode === 229) return
      if (action === 'allow') void allow()
      else void reject(true)
      return
    }
    if (inEditable) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        target.blur()
      }
      return
    }
  }

  function collapseWindow(): void {
    setExpanded(false)
    if (typeof document === 'undefined') return
    requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('[data-arf-expand]')?.focus()
    })
  }

  useEffect(() => {
    if (!expanded || typeof document === 'undefined' || typeof window === 'undefined') return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      const target = event.target instanceof Element ? event.target : null
      if (target !== null && target.closest('textarea, input, select, [contenteditable="true"], [contenteditable=""]') !== null) return
      event.preventDefault()
      event.stopPropagation()
      collapseWindow()
    }
    window.addEventListener('keydown', onKey, true)
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-arf-overlay] .arf-body')?.focus({ preventScroll: true })
    })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = previousOverflow
    }
  }, [expanded])

  function scrollToAnnotation(index: number, behavior: ScrollBehavior = 'smooth'): void {
    if (typeof window === 'undefined') return
    const viewportElement = viewportRef.current
    const host = inspectorRef.current
    if (viewportElement === null || host === null) return
    const pin = host.querySelector<HTMLElement>(`[data-arf-pin="${index}"]`)
    if (pin === null) return
    const viewportRect = viewportElement.getBoundingClientRect()
    const pinRect = pin.getBoundingClientRect()
    const top = viewportElement.scrollTop + (pinRect.top - viewportRect.top) - viewportElement.clientHeight / 2 + pinRect.height / 2
    const targetTop = Math.max(0, top)
    if (typeof viewportElement.scrollTo === 'function') {
      viewportElement.scrollTo({ top: targetTop, behavior: prefersReducedMotion ? 'auto' : behavior })
    } else {
      viewportElement.scrollTop = targetTop
    }
  }

  function selectAnnotation(index: number, options: { readonly scroll?: boolean; readonly behavior?: ScrollBehavior } = {}): void {
    if (annotationCount === 0) return
    const target = (index + annotationCount) % annotationCount
    setPinned(target)
    setHover(null)
    if (options.scroll === false) return
    if (rawMode) {
      setRawMode(false)
      requestAnimationFrame(() => { requestAnimationFrame(() => { scrollToAnnotation(target, options.behavior) }) })
      return
    }
    scrollToAnnotation(target, options.behavior)
  }

  function enterAnnotation(index: number): void {
    setHover(index)
  }

  function leaveAnnotation(index: number): void {
    setHover(current => current === index ? null : current)
  }

  const pinsFor = (annotations: readonly ShellViewAnnotation[]): Map<number, number[]> => {
    const pins = new Map<number, number[]>()
    annotations.forEach((annotation) => {
      const bucket = pins.get(annotation.end)
      if (bucket === undefined) pins.set(annotation.end, [annotation.index])
      else bucket.push(annotation.index)
    })
    return pins
  }
  const mainPins = pinsFor(mainAnnotations)

  const allowHint = approvalShortcutHint('allow')
  const rejectHint = approvalShortcutHint('reject')
  const rejectLabel = busy === 'reject'
    ? t('submitting')
    : sendsWithNote
      ? t('rejectWithNote')
      : t('reject')
  const privacyNotice = review !== null && translationEnabled && translation.status !== 'skipped'
    ? t('review.privacy')
    : undefined

  const operatorHintText = (token: string): string | undefined => {
    switch (token) {
      case ';': return t('review.op.semicolon')
      case '&&': return t('review.op.and')
      case '||': return t('review.op.or')
      case '|': return t('review.op.pipe')
      case '&': return t('review.op.amp')
      case '|&': return t('review.op.pipeAnd')
      default: return undefined
    }
  }

  const showOperatorHint = (token: string, element: HTMLElement): void => {
    const text = operatorHintText(token)
    if (text === undefined || typeof window === 'undefined') return
    const rect = element.getBoundingClientRect()
    const width = 246
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), Math.max(8, window.innerWidth - width - 8))
    const below = rect.top < 96
    setOperatorHint({ text, left, top: below ? rect.bottom + 8 : rect.top - 8, below })
  }

  function toggleCommandCard(id: number): void {
    setCollapsedCards((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function revealCommandCard(id: number): void {
    setCollapsedCards((current) => {
      const next = new Set(current)
      let currentCard = commandStringById.get(id)
      while (currentCard !== undefined) {
        next.delete(currentCard.id)
        currentCard = currentCard.parent === null ? undefined : commandStringById.get(currentCard.parent)
      }
      return next
    })
    if (typeof window === 'undefined') return
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const viewport = viewportRef.current
        const host = inspectorRef.current
        if (viewport === null || host === null) return
        const card = host.querySelector<HTMLElement>(`[data-arf-command-card="${id}"]`)
        if (card === null) return
        const viewportRect = viewport.getBoundingClientRect()
        const cardRect = card.getBoundingClientRect()
        const top = viewport.scrollTop + (cardRect.top - viewportRect.top) - 12
        viewport.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion ? 'auto' : 'smooth' })
        card.focus({ preventScroll: true })
      })
    })
  }

  const renderPins = (pins: readonly number[] | undefined): ReactNode => {
    if (pins === undefined || pins.length === 0) return null
    return pins.map(index => (
      <button
        key={`pin-${index}`}
        type="button"
        className="arf-pin"
        data-arf-pin={index}
        aria-label={t('review.annotationPin', { index: String(index + 1) })}
        aria-pressed={pinnedIndex === index}
        onMouseEnter={() => { enterAnnotation(index) }}
        onMouseLeave={() => { leaveAnnotation(index) }}
        onFocus={() => { enterAnnotation(index) }}
        onBlur={() => { leaveAnnotation(index) }}
        onClick={(event) => {
          event.stopPropagation()
          selectAnnotation(index)
        }}
      >
        {index + 1}
      </button>
    ))
  }

  const renderCodeRow = (
    line: ShellLayoutLine,
    row: VisualRow,
    rowIndex: number,
    annotations: readonly ShellViewAnnotation[],
    markers: readonly ShellCommandStringMarker[],
    pinsByEnd: Map<number, number[]>,
  ): ReactNode => {
    const pieces = rowPieces(line, row, annotations, markers)
    const nodes: ReactNode[] = []
    let runNote: number | undefined
    let runPieces: RowPiece[] = []
    const flushRun = (): void => {
      if (runPieces.length === 0) return
      const endOffset = runPieces[runPieces.length - 1]!.end
      const pins = pinsByEnd.get(line.start + endOffset)
      const spans = runPieces.map((piece, pieceIndex) => {
        const text = line.text.slice(piece.start, piece.end)
        if (piece.card !== undefined) {
          const cardId = piece.card
          return (
            <button
              key={pieceIndex}
              type="button"
              className="arf-command-chip"
              data-arf-command-chip={cardId}
              aria-label={t('review.commandCardAria', { index: String(cardId) })}
              onClick={(event) => {
                event.stopPropagation()
                revealCommandCard(cardId)
              }}
            >
              {text}
            </button>
          )
        }
        if (explainOperators && piece.kind === 'operator' && operatorHintText(text) !== undefined) {
          return (
            <button
              key={pieceIndex}
              type="button"
              className="arf-opbtn"
              aria-label={t('review.opAria', { token: text })}
              onMouseEnter={(event) => { showOperatorHint(text, event.currentTarget) }}
              onMouseLeave={() => { setOperatorHint(null) }}
              onFocus={(event) => { showOperatorHint(text, event.currentTarget) }}
              onBlur={() => { setOperatorHint(null) }}
              onClick={(event) => {
                event.stopPropagation()
                showOperatorHint(text, event.currentTarget)
              }}
            >
              {text}
            </button>
          )
        }
        return (
          <span key={pieceIndex} className={tokenClassName(piece.kind)}>
            {text}
          </span>
        )
      })
      if (runNote === undefined) {
        nodes.push(<span key={`run-${rowIndex}-${nodes.length}`}>{spans}{renderPins(pins)}</span>)
      } else {
        const noteIndex = runNote
        const classes = ['arf-hit']
        if (pinnedIndex === noteIndex) classes.push('arf-hit--pinned')
        if (hover === noteIndex) classes.push('arf-hit--hovered')
        nodes.push(
          <mark
            key={`run-${rowIndex}-${nodes.length}`}
            className={classes.join(' ')}
            data-arf-hit={noteIndex}
            style={{ '--arf-order': noteIndex } as CSSProperties}
            onMouseEnter={() => { enterAnnotation(noteIndex) }}
            onMouseLeave={() => { leaveAnnotation(noteIndex) }}
            onClick={() => { selectAnnotation(noteIndex) }}
            title={annotationList[noteIndex]?.title}
          >
            {spans}
            {renderPins(pins)}
          </mark>,
        )
      }
      runPieces = []
    }
    for (const piece of pieces) {
      if (piece.note !== runNote) {
        flushRun()
        runNote = piece.note
      }
      runPieces.push(piece)
    }
    flushRun()
    return <div key={rowIndex} className="arf-code-row" style={row.indent > 0 ? { paddingLeft: `${row.indent}ch` } : undefined}>{nodes}</div>
  }

  const renderLine = (
    line: ShellLayoutLine,
    collapsed: boolean,
    annotations: readonly ShellViewAnnotation[],
    markers: readonly ShellCommandStringMarker[],
    pinsByEnd: Map<number, number[]>,
  ): ReactNode => {
    const annotated = lineHasAnnotation(line, annotations)
    const classes = ['arf-code-line']
    if (annotated) classes.push('arf-code-line--annotated')
    if (collapsed) classes.push('arf-code-line--collapsed')
    const rows = line.rows.length > 0 ? line.rows : [{ start: 0, end: 0, indent: 0 }]
    return (
      <div
        key={line.index}
        className={classes.join(' ')}
        data-arf-line={line.index + 1}
        aria-hidden={collapsed ? true : undefined}
      >
        <div className="arf-code-line-clip">
          <div className="arf-code-line-inner">
            <div className="arf-code-gutter" aria-hidden="true">
              <span className="arf-ln">{line.index + 1}</span>
              {rows.slice(1).map((_, index) => <span key={index} className="arf-cont">↳</span>)}
            </div>
            <div className="arf-code-rows">
              {rows.map((row, rowIndex) => renderCodeRow(line, row, rowIndex, annotations, markers, pinsByEnd))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderedLines: ReactNode[] = []
  let hiddenCount = 0
  for (const line of layout) {
    const annotated = lineHasAnnotation(line, mainAnnotations)
    const collapsed = focusMode && !annotated
    if (focusMode && annotated && hiddenCount > 0) {
      renderedLines.push(
        <div key={`fold-${line.index}`} className="arf-fold-row" aria-hidden="true">
          <span className="arf-fold-gutter" />
          <i />
          <span>{t('review.foldLines', { count: String(hiddenCount) })}</span>
          <i />
        </div>,
      )
      hiddenCount = 0
    }
    if (collapsed) hiddenCount += 1
    renderedLines.push(renderLine(line, collapsed, mainAnnotations, mainMarkers, mainPins))
  }
  if (focusMode && hiddenCount > 0) {
    renderedLines.push(
      <div key="fold-end" className="arf-fold-row" aria-hidden="true">
        <span className="arf-fold-gutter" />
        <i />
        <span>{t('review.foldLines', { count: String(hiddenCount) })}</span>
        <i />
      </div>,
    )
  }

  const renderCommandCard = (commandString: ShellCommandString): ReactNode => {
    const collapsed = collapsedCards.has(commandString.id)
    const children = commandStrings.filter(child => child.parent === commandString.id)
    const source = props.command.slice(commandString.innerStart, commandString.innerEnd)
    const view = buildCommandStringView(source, commandString.innerStart, commandStrings, commandString.id, cardLabel)
    const cardLayout = layoutShell(view.text, maxContent, measure)
    const cardAnnotations = mapCommandStringAnnotations(
      annotationList,
      commandString.innerStart,
      commandString.innerEnd,
      children,
      view.replacements,
    )
    const cardPins = pinsFor(cardAnnotations)
    const rows = cardLayout.map(line => (
      <Fragment key={line.index}>
        {line.rows.map((row, rowIndex) => renderCodeRow(line, row, rowIndex, cardAnnotations, view.markers, cardPins))}
      </Fragment>
    ))
    return (
      <section
        key={commandString.id}
        className={`arf-command-card${collapsed ? ' arf-command-card--collapsed' : ''}`}
        data-arf-command-card={commandString.id}
        tabIndex={-1}
      >
        <div className="arf-command-card-head">
          <button
            type="button"
            className="arf-command-card-toggle"
            aria-expanded={!collapsed}
            onClick={() => { toggleCommandCard(commandString.id) }}
          >
            <span className="arf-command-card-arrow" aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
            <span className="arf-command-card-title">
              {t('review.commandCardTitle', { index: String(commandString.id) })}
            </span>
            {commandString.wrapper !== undefined
              ? <span className="arf-command-card-wrapper">{commandString.wrapper}</span>
              : null}
          </button>
        </div>
        {collapsed
          ? null
          : (
            <div className="arf-command-card-body">
              <div className="arf-code-lines arf-code-lines--card">{rows}</div>
              {children.length > 0
                ? <div className="arf-command-cards arf-command-cards--nested">{children.map(renderCommandCard)}</div>
                : null}
            </div>
          )}
      </section>
    )
  }

  const renderCommandCards = (): ReactNode => {
    if (!cardsActive) return null
    const roots = commandStrings.filter(commandString => commandString.parent === null)
    return <div className="arf-command-cards">{roots.map(renderCommandCard)}</div>
  }

  const renderAnnotationsRail = (): ReactNode => {
    if (!annotationEnabled) return null
    return (
      <aside className="arf-rail" aria-label={t('review.annotations')}>
        <div className="arf-rail-head">
          <span>{t('review.annotations')}</span>
          <span className="arf-rail-count">{annotating ? '…' : annotationCount}</span>
          <span className="arf-rail-hint">{annotating ? t('review.annotating') : t('review.sortedByPosition')}</span>
        </div>
        <div className="arf-rail-list">
          {annotating
            ? (
              <div className="arf-rail-skeleton" aria-hidden="true">
                {[0, 1].map(index => (
                  <div key={index} className="arf-skeleton-card">
                    <i className="arf-skeleton-pill" />
                    <i className="arf-skeleton-line arf-skeleton-line--72" />
                    <i className="arf-skeleton-line arf-skeleton-line--90" />
                    <i className="arf-skeleton-line arf-skeleton-line--58" />
                  </div>
                ))}
              </div>
            )
            : annotationsState.status === 'failed'
              ? <div className="arf-rail-state">{t('review.annotationsFailed')}</div>
              : annotationsState.status === 'skipped' || annotationCount === 0
                ? <div className="arf-rail-state">{annotationsState.status === 'skipped' ? t('review.annotationsSkipped') : t('review.annotationsEmpty')}</div>
                : annotationList.map((annotation, index) => {
                  const classes = ['arf-note-card']
                  if (pinnedIndex === index) classes.push('arf-note-card--pinned')
                  if (hover === index) classes.push('arf-note-card--hovered')
                  return (
                    <button
                      key={`${annotation.start}-${annotation.end}-${index}`}
                      type="button"
                      className={classes.join(' ')}
                      data-arf-note-card={index}
                      style={{ '--arf-order': index } as CSSProperties}
                      aria-pressed={pinnedIndex === index}
                      onMouseEnter={() => { enterAnnotation(index) }}
                      onMouseLeave={() => { leaveAnnotation(index) }}
                      onFocus={() => { enterAnnotation(index) }}
                      onBlur={() => { leaveAnnotation(index) }}
                      onClick={() => { selectAnnotation(index) }}
                    >
                      <span className="arf-note-top">
                        <span className="arf-note-num">{index + 1}</span>
                        <span className="arf-note-kind">{annotation.title}</span>
                        <span className="arf-note-loc">{`L${lineNumberAtOffset(props.command, annotation.start)}`}</span>
                      </span>
                      <span className="arf-note-body">{renderInlineCode(annotation.note)}</span>
                      <span className="arf-note-quote">{annotation.quote}</span>
                    </button>
                  )
                })}
        </div>
      </aside>
    )
  }

  const renderReason = (): ReactNode => (
    <section
      className={`arf-verdict arf-verdict--card${reasonOverflow ? ' arf-verdict--overflow' : ''}${reasonExpanded ? ' arf-verdict--expanded' : ''}`}
      aria-label={t('reviewerReason')}
    >
      <div className="arf-verdict-main">
        <div className="arf-verdict-head">
          <span className="arf-verdict-label">{t('reviewerReason')}</span>
          {translation.status === 'loading' ? <span className="arf-status">{t('translating')}</span> : null}
          {translation.status === 'failed' ? <span className="arf-status">{t('translationFailed')}</span> : null}
          {privacyNotice !== undefined
            ? (
              <span
                className="arf-info"
                role="img"
                tabIndex={0}
                aria-label={privacyNotice}
                title={privacyNotice}
              >
                i
              </span>
            )
            : null}
          <div className="arf-verdict-actions">
            {review !== null && translated !== undefined && config.showOriginal
              ? (
                <button type="button" className="arf-verdict-toggle" onClick={() => { setShowOriginalText(value => !value) }}>
                  {showOriginalText ? t('hideOriginal') : t('showOriginal')}
                </button>
              )
              : null}
          </div>
        </div>
        <div className="arf-verdict-reason">
          <div
            id={reasonId}
            ref={reasonMeter}
            className="arf-verdict-measure"
            aria-hidden="true"
          >
            {displayedReason}
          </div>
          <div
            className={`arf-verdict-text${reasonOverflow && !reasonExpanded ? ' arf-verdict-text--collapsed' : ''}${reasonExpanded ? ' arf-verdict-text--expanded' : ''}`}
            data-auto-review-feedback-reason=""
            tabIndex={0}
          >
            {displayedReason}
          </div>
        </div>
        {reasonOverflow
          ? (
            <div className="arf-verdict-foot">
              <button
                type="button"
                className="arf-verdict-more"
                aria-expanded={reasonExpanded}
                aria-controls={reasonId}
                onClick={() => { setReasonExpanded(value => !value) }}
              >
                {reasonExpanded ? t('collapseReviewer') : t('expandReviewer')}
              </button>
            </div>
          )
          : null}
      </div>
    </section>
  )

  const renderNote = (): ReactNode => (
    noteVisible
      ? (
        <div className="arf-note arf-note--review">
          <div className="arf-note-head">
            <label className="arf-label" htmlFor={noteId(approval.key)}>{t('review.noteLabel')}</label>
            <span className="arf-counter" data-over={noteTooLong}>{t('noteCounter', { count: String(note.length), max: String(config.noteMaxChars) })}</span>
          </div>
          <textarea
            id={noteId(approval.key)}
            className="arf-textarea"
            value={note}
            placeholder={t('notePlaceholder')}
            disabled={!editable}
            rows={2}
            onChange={(event) => { setNote(event.target.value) }}
          />
          {noteTooLong
            ? <div className="arf-error" role="alert">{t('noteTooLong', { max: String(config.noteMaxChars) })}</div>
            : null}
        </div>
      )
      : null
  )

  const renderProblem = (): ReactNode => (
    <>
      {error !== null
        ? (
          <div className="arf-error" role="alert">
            <span>{formatError(error, config, t)}</span>
            {error.code !== 'note-too-long'
              ? (
                <>
                  <button type="button" className="arf-btn arf-btn-ghost" disabled={!editable} onClick={() => { setError(null); void reject(true) }}>
                    {t('retry')}
                  </button>
                  <button type="button" className="arf-btn arf-btn-ghost" disabled={!editable} onClick={() => { setError(null); void rejectWithoutNote() }}>
                    {t('rejectWithoutNote')}
                  </button>
                </>
              )
              : null}
          </div>
        )
        : null}

      {!editable && busy === null
        ? <div className="arf-status">{aborted ? t('cancelled') : t('alreadySettled')}</div>
        : null}
    </>
  )

  const renderActionRow = (compactCard: boolean): ReactNode => {
    const annotationsKnown = annotationsState.status === 'ok'
    const forwardLabel = compactCard || !annotationsKnown
      ? t(forced ? 'review.forwardForcedAnnotationsLazy' : 'review.forwardAnnotationsLazy')
      : t(forced ? 'review.forwardForcedAnnotations' : 'review.forwardAnnotations', { count: String(annotationCount) })
    return (
      <div className="arf-action-row">
        {canForward
          ? (
            <label className="arf-check">
              <input
                type="checkbox"
                checked={forward}
                disabled={!editable || forced}
                onChange={(event) => { setForward(event.target.checked) }}
              />
              {forwardLabel}
            </label>
          )
          : null}
        <div className="arf-actions">
          <button
            type="button"
            className="arf-btn arf-btn-outline arf-btn-reject"
            disabled={!editable || noteTooLong}
            aria-keyshortcuts={rejectHint.aria}
            onClick={() => { void reject(true) }}
          >
            {rejectLabel}
            <ShortcutHint hint={rejectHint} />
          </button>
          <button
            type="button"
            className="arf-btn arf-btn-primary"
            disabled={!editable}
            aria-keyshortcuts={allowHint.aria}
            onClick={() => { void allow() }}
          >
            {busy === 'allow' ? t('submitting') : t('allowOnce')}
            <ShortcutHint hint={allowHint} />
          </button>
        </div>
      </div>
    )
  }

  const renderCard = (inOverlay: boolean): ReactNode => (
    <div
      className={`arf-card arf-card--review${inOverlay ? ' arf-card--window' : ''}`}
      data-arf-card={inOverlay ? 'window' : 'inline'}
    >
      {inOverlay
        ? (
          <header className="arf-window-header">
            {overlayRect?.fallbackChrome === true
              ? (
                <div className="arf-window-leading">
                  <button
                    type="button"
                    className="arf-window-icon"
                    aria-label={t('review.openSidebar')}
                    title={t('review.openSidebar')}
                    onClick={() => { props.toggleSidebar() }}
                  >
                    <SidebarIcon />
                  </button>
                  <button
                    type="button"
                    className="arf-window-icon"
                    aria-label={t('review.newSession')}
                    title={t('review.newSession')}
                    onClick={() => { props.startSession() }}
                  >
                    <NewSessionIcon />
                  </button>
                </div>
              )
              : null}
            <div>
              <div className="arf-window-kicker">
                <span className="arf-dot" aria-hidden="true" />
                {busy === null ? t('waiting') : t('submitting')}
              </div>
              <h2 className="arf-window-title">{t('review.title')}</h2>
              <p className="arf-window-subtitle">{t('title.review')}</p>
            </div>
            <div className="arf-window-actions">
              <button type="button" className="arf-window-exit" onClick={collapseWindow}>
                <ExitFullscreenIcon />
                <span>{t('review.exitFullscreen')}</span>
              </button>
            </div>
          </header>
        )
        : null}
      <div
        className={`arf-body arf-body--review${inOverlay ? ' arf-window-body' : ''}`}
        role="group"
        aria-label={t('dialog.aria')}
        tabIndex={0}
      >
        {inOverlay && (annotating || translation.status === 'loading')
          ? <div className="arf-window-loading" role="progressbar" aria-label={t('review.annotating')} />
          : null}
        {renderReason()}

        <section
          className={`arf-inspector${annotationEnabled ? '' : ' arf-inspector--single'}`}
          ref={inspectorRef}
          aria-label={t('review.inspectorAria')}
          aria-busy={annotating}
          data-arf-pinned={String(pinnedIndex)}
          data-arf-hover={hover === null ? '' : String(hover)}
        >
          <div className="arf-stage">
            <div className="arf-stage-bar">
              <span className="arf-panel-label">{t('review.commandHeading')}</span>
              <button
                type="button"
                role="switch"
                className="arf-explain-toggle"
                aria-checked={commandCards}
                title={t('review.commandCardsTitle')}
                onClick={() => { setCommandCards(value => !value) }}
              >
                <span className="arf-switch" aria-hidden="true"><i /></span>
                <span>{t('review.commandCards')}</span>
              </button>
              <button
                type="button"
                role="switch"
                className="arf-explain-toggle"
                aria-checked={explainOperators}
                title={t('review.explainSeparators')}
                onClick={() => { setExplainOperators(value => !value) }}
              >
                <span className="arf-switch" aria-hidden="true"><i /></span>
                <span>{t('review.explainSeparators')}</span>
              </button>
              <div className="arf-stage-tools">
                <button
                  type="button"
                  className="arf-toolbtn arf-toolbtn--icon"
                  aria-pressed={focusMode}
                  aria-label={focusMode ? t('review.showAll') : t('review.focus')}
                  disabled={annotationCount === 0}
                  title={t('review.focusTitle')}
                  onClick={() => { setFocusMode(value => !value) }}
                >
                  <FocusIcon />
                </button>
                <button
                  type="button"
                  className="arf-toolbtn"
                  aria-pressed={rawMode}
                  title={t('review.rawTitle')}
                  onClick={() => { setRawMode(value => !value) }}
                >
                  <span>{rawMode ? t('review.formatted') : t('review.rawAction')}</span>
                </button>
                <button
                  type="button"
                  className="arf-toolbtn"
                  title={t('review.copy')}
                  aria-label={t('review.copy')}
                  onClick={() => {
                    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
                    if (clipboard?.writeText === undefined) {
                      showFeedbackToast(t('review.copyFailed'), true)
                      return
                    }
                    void clipboard.writeText(props.command).then(() => {
                      showFeedbackToast(t('review.copied'))
                    }, () => {
                      showFeedbackToast(t('review.copyFailed'), true)
                    })
                  }}
                >
                  <span>{t('review.copyAction')}</span>
                </button>
              </div>
            </div>
            <div
              className="arf-code-viewport"
              ref={viewportRef}
              onScroll={() => { setOperatorHint(null) }}
            >
              {rawMode
                ? <pre className="arf-raw-code" aria-label={t('review.raw')}>{props.command}</pre>
                : (
                  <>
                    <div className="arf-code-lines" id={annotationId}>
                      {renderedLines}
                    </div>
                    {renderCommandCards()}
                  </>
                )}
            </div>
          </div>
          {renderAnnotationsRail()}
        </section>

        {renderNote()}
        {renderProblem()}
      </div>
      {renderActionRow(false)}
    </div>
  )

  const renderCompactCard = (): ReactNode => (
    <div className="arf-card arf-card--review arf-card--compact" data-arf-card="inline">
      <div className="arf-strip">
        <span className="arf-dot" aria-hidden="true" />
        <span>{busy === null ? t('waiting') : t('submitting')}</span>
        <span className="arf-strip-sep" aria-hidden="true">|</span>
        <span className="arf-strip-title">{t('title.review')}</span>
      </div>
      <div className="arf-body arf-body--review arf-body--compact" role="group" aria-label={t('dialog.aria')} tabIndex={0}>
        <div className="arf-compact-command">
          <span className="arf-compact-command-label">{t('review.commandHeading')}</span>
          <code className="arf-compact-command-code" title={props.command}>{props.command}</code>
          <button
            type="button"
            className="arf-inspect-btn"
            data-arf-expand=""
            aria-expanded={expanded}
            onClick={() => { setExpanded(true) }}
          >
            <FullscreenIcon />
            <span>{t('review.expandInline')}</span>
          </button>
        </div>
        {renderReason()}
        {renderProblem()}
      </div>
      {renderNote()}
      {renderActionRow(true)}
    </div>
  )

  return (
    <div
      ref={root}
      className={`arf-root arf-root--review arf-review-surface${expanded ? ' arf-root--expanded' : ' arf-root--compact'}${!expanded && reasonExpanded ? ' arf-root--reading' : ''}`}
      aria-busy={busy !== null}
      data-auto-review-feedback-card={approval.key}
      onKeyDown={keydown}
      onKeyUpCapture={() => { compositionEnded.current = false }}
      onCompositionStartCapture={() => { composing.current = true }}
      onCompositionEndCapture={() => { composing.current = false; compositionEnded.current = true }}
    >
      {expanded ? null : renderCompactCard()}
      {expanded && overlayRect !== null && typeof document !== 'undefined'
        ? createPortal(
          <div
            className="arf-overlay arf-review-surface"
            data-arf-overlay=""
            style={{
              left: overlayRect.left,
              top: overlayRect.top,
              width: overlayRect.width,
              height: overlayRect.height,
              right: 'auto',
              bottom: 'auto',
              // The sidebar drawer paints above the frame; let it cover the
              // inspector while it is open instead of hiding behind the portal.
              zIndex: overlayRect.drawerOpen ? 60 : undefined,
              transition: overlayRect.animating ? OVERLAY_SIDEBAR_TRANSITION : undefined,
              '--arf-chrome-inset-left': `${overlayRect.insetLeft}px`,
              '--arf-chrome-inset-top': `${overlayRect.insetTop}px`,
            } as CSSProperties}
          >
            <div className="arf-overlay-backdrop" aria-hidden="true" onClick={collapseWindow} />
            <div className="arf-overlay-card" role="dialog" aria-modal="true" aria-label={t('dialog.aria')}>
              {renderCard(true)}
            </div>
          </div>,
          document.body,
        )
        : null}
      {operatorHint !== null && typeof document !== 'undefined'
        ? createPortal(
          <div
            className={`arf-optip arf-review-surface${operatorHint.below ? ' arf-optip--below' : ''}`}
            role="tooltip"
            style={{ left: operatorHint.left, top: operatorHint.top }}
          >
            {operatorHint.text}
          </div>,
          document.body,
        )
        : null}
    </div>
  )
}
