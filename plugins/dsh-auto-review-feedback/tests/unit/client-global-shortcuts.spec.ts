// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { globalApprovalShortcut } from '../../src/client/global-shortcuts.js'
import { shortcutInput } from './shortcut-harness.js'

const state = { editable: true }
const WINDOWS = 'Win32'
const MAC = 'MacIntel'

afterEach(() => { document.body.innerHTML = '' })

describe('DSH-wide approval shortcuts', () => {
  it('allows with Ctrl+Enter and rejects with Alt+Enter from the page', () => {
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', control: true } }).input,
      state,
      WINDOWS,
    )).toEqual({ action: 'allow' })
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', alt: true } }).input,
      state,
      WINDOWS,
    )).toEqual({ action: 'reject' })
  })

  it('uses Command+Enter on Apple platforms and ignores Control+Enter there', () => {
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', meta: true } }).input,
      state,
      MAC,
    )).toEqual({ action: 'allow' })
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', control: true } }).input,
      state,
      MAC,
    )).toBeNull()
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', alt: true } }).input,
      state,
      MAC,
    )).toEqual({ action: 'reject' })
  })

  it('does not treat plain Enter or Escape as approval shortcuts', () => {
    expect(globalApprovalShortcut(shortcutInput().input, state, WINDOWS)).toBeNull()
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Escape' } }).input,
      state,
      WINDOWS,
    )).toBeNull()
  })

  it('does not act when the approval is no longer editable', () => {
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', control: true } }).input,
      { ...state, editable: false },
      WINDOWS,
    )).toBeNull()
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', alt: true } }).input,
      { ...state, editable: false },
      WINDOWS,
    )).toBeNull()
  })

  it('leaves every key aimed inside a review card to the card handler', () => {
    const card = document.createElement('div')
    card.setAttribute('data-auto-review-feedback-card', 'approval:1')
    const child = document.createElement('span')
    card.append(child)
    document.body.append(card)
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', control: true }, context: { target: child } }).input,
      state,
      WINDOWS,
    )).toBeNull()
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'Enter', alt: true }, context: { target: child } }).input,
      state,
      WINDOWS,
    )).toBeNull()
  })

  it.each(['button', 'a', 'summary', 'select', 'textarea', 'input'])(
    'leaves the confirm chord to a %s control',
    (tag) => {
      const control = document.createElement(tag)
      if (tag === 'a') control.setAttribute('href', '#')
      document.body.append(control)
      expect(globalApprovalShortcut(
        shortcutInput({ gesture: { code: 'Enter', control: true }, context: { target: control } }).input,
        state,
        WINDOWS,
      )).toBeNull()
    },
  )

  it.each(['menuitem', 'option', 'tab', 'checkbox', 'textbox'])(
    'leaves the reject chord to another %s role',
    (role) => {
      const control = document.createElement('div')
      control.setAttribute('role', role)
      document.body.append(control)
      expect(globalApprovalShortcut(
        shortcutInput({ gesture: { code: 'Enter', alt: true }, context: { target: control } }).input,
        state,
        WINDOWS,
      )).toBeNull()
    },
  )

  it('leaves editable fields, terminals, and open menus or dialogs alone', () => {
    for (const context of [{ region: 'editable' }, { region: 'terminal' }, { modal: 'dialog' }] as const) {
      expect(globalApprovalShortcut(
        shortcutInput({ gesture: { code: 'Enter', control: true }, context }).input,
        state,
        WINDOWS,
      )).toBeNull()
      expect(globalApprovalShortcut(
        shortcutInput({ gesture: { code: 'Enter', alt: true }, context }).input,
        state,
        WINDOWS,
      )).toBeNull()
    }
  })

  it('ignores prevented, composing, repeated, and extra-modifier input', () => {
    for (const gesture of [
      { defaultPrevented: true, control: true },
      { composing: true, control: true },
      { repeat: true, control: true },
      { shift: true, control: true },
      { alt: true, control: true },
      { meta: true, control: true },
      { shift: true, alt: true },
      { meta: true, alt: true },
    ]) {
      expect(globalApprovalShortcut(
        shortcutInput({ gesture: { code: 'Enter', ...gesture } }).input,
        state,
        WINDOWS,
      )).toBeNull()
    }
    expect(globalApprovalShortcut(
      shortcutInput({ gesture: { code: 'KeyA', control: true } }).input,
      state,
      WINDOWS,
    )).toBeNull()
  })
})
