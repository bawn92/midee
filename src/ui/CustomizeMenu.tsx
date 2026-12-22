import { createSignal, For } from 'solid-js'
import { render } from 'solid-js/web'
import { LOCALES, type LocaleCode, locale, t } from '../i18n'
import { trackEvent } from '../telemetry'
import { icons } from './icons'
import { FEEDBACK_URL, isNarrowViewport } from './utils'

// Settings popover: the few things worth changing about the room and the
// score, one tap away. How the rooms look is not one of them.
//
// Pattern mirrors InstrumentMenu: a pill trigger anchored in the topbar +
// a fixed-position popover anchored under it (or rendered as a
// bottom sheet on narrow viewports via shared CSS).

export interface CustomizeMenuCallbacks {
  onTogglePianoFocus: () => void
  onToggleRoomSound: () => void
  onToggleChord: () => void
  onToggleNoteLabels: () => void
  onSelectLocale: (code: LocaleCode) => void
}

interface TriggerProps {
  isOpen: () => boolean
  onToggle: () => void
  registerEl: (el: HTMLButtonElement) => void
}

function TriggerView(props: TriggerProps) {
  return (
    <button
      ref={(el) => props.registerEl(el)}
      class="ts-pill ts-pill--customize"
      classList={{ 'ts-pill--open': props.isOpen() }}
      id="ts-customize"
      type="button"
      aria-label={t('customize.aria')}
      aria-haspopup="dialog"
      aria-expanded={props.isOpen()}
      aria-controls="ts-appearance-panel"
      data-tip={t('customize.aria')}
      onClick={() => props.onToggle()}
    >
      <span
        class="ts-customize-icon"
        id="ts-customize-icon"
        aria-hidden="true"
        innerHTML={icons.sliders(16)}
      />
      <span class="ts-customize-label" id="ts-customize-label">
        {t('customize.title')}
      </span>
      <svg
        class="ts-customize-chev"
        width="10"
        height="10"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polyline points="6 9 12 15 18 9" />
      </svg>
    </button>
  )
}

interface MenuProps {
  pianoFocusOn: () => boolean
  roomSoundOn: () => boolean
  chordOn: () => boolean
  noteLabelsOn: () => boolean
  isOpen: () => boolean
  isSheet: () => boolean
  onTogglePianoFocus: () => void
  onToggleRoomSound: () => void
  onToggleChord: () => void
  onToggleNoteLabels: () => void
  onSelectLocale: (code: LocaleCode) => void
  onClose: () => void
  registerEl: (el: HTMLElement) => void
}

function MenuView(props: MenuProps) {
  return (
    <div
      ref={(el) => props.registerEl(el)}
      id="ts-appearance-panel"
      role="dialog"
      aria-labelledby="ts-appearance-title"
      aria-hidden={!props.isOpen()}
      inert={!props.isOpen()}
      class="ts-popover ts-customize-menu"
      classList={{
        'ts-popover--open': props.isOpen(),
        'popover--sheet': props.isSheet(),
      }}
    >
      <div class="panel-header">
        <span class="panel-label" id="ts-appearance-title">
          {t('customize.title')}
        </span>
        <button
          class="panel-close-btn"
          type="button"
          aria-label={t('midiPicker.close')}
          onClick={() => props.onClose()}
          innerHTML={icons.close(14)}
        />
      </div>

      <div class="ts-customize-body">
        <div class="customize-section customize-section--toggle">
          <button
            class="customize-toggle"
            classList={{ 'customize-toggle--on': props.pianoFocusOn() }}
            type="button"
            aria-pressed={props.pianoFocusOn() ? 'true' : 'false'}
            onClick={() => props.onTogglePianoFocus()}
          >
            <span class="customize-toggle-body">
              <span class="customize-toggle-name">{t('focus.name')}</span>
              <span class="customize-toggle-sub">{t('focus.sub')}</span>
            </span>
            <span class="customize-toggle-switch" aria-hidden="true">
              <span class="customize-toggle-knob"></span>
            </span>
          </button>
          <button
            class="customize-toggle"
            classList={{ 'customize-toggle--on': props.roomSoundOn() }}
            type="button"
            aria-pressed={props.roomSoundOn() ? 'true' : 'false'}
            onClick={() => props.onToggleRoomSound()}
          >
            <span class="customize-toggle-body">
              <span class="customize-toggle-name">{t('customize.roomSound')}</span>
              <span class="customize-toggle-sub">{t('customize.roomSound.sub')}</span>
            </span>
            <span class="customize-toggle-switch" aria-hidden="true">
              <span class="customize-toggle-knob"></span>
            </span>
          </button>
          <button
            class="customize-toggle"
            classList={{ 'customize-toggle--on': props.chordOn() }}
            type="button"
            aria-pressed={props.chordOn() ? 'true' : 'false'}
            onClick={() => props.onToggleChord()}
          >
            <span class="customize-toggle-body">
              <span class="customize-toggle-name">{t('customize.chord')}</span>
              <span class="customize-toggle-sub">{t('customize.chord.sub')}</span>
            </span>
            <span class="customize-toggle-switch" aria-hidden="true">
              <span class="customize-toggle-knob"></span>
            </span>
          </button>
          <button
            class="customize-toggle"
            classList={{ 'customize-toggle--on': props.noteLabelsOn() }}
            type="button"
            aria-pressed={props.noteLabelsOn() ? 'true' : 'false'}
            onClick={() => props.onToggleNoteLabels()}
          >
            <span class="customize-toggle-body">
              <span class="customize-toggle-name">{t('customize.noteLabels')}</span>
              <span class="customize-toggle-sub">{t('customize.noteLabels.sub')}</span>
            </span>
            <span class="customize-toggle-switch" aria-hidden="true">
              <span class="customize-toggle-knob"></span>
            </span>
          </button>
        </div>

        <div class="customize-section">
          <div class="customize-section-head">
            <span class="customize-section-label">{t('customize.language')}</span>
          </div>
          <div class="customize-locale-row">
            <For each={LOCALES}>
              {(l) => (
                <button
                  class="customize-locale-chip"
                  classList={{ 'customize-locale-chip--on': l.code === locale.value }}
                  type="button"
                  data-locale={l.code}
                  aria-label={l.nativeName}
                  aria-pressed={l.code === locale.value}
                  onClick={() => props.onSelectLocale(l.code)}
                >
                  <span class="customize-locale-chip-label">{l.nativeName}</span>
                </button>
              )}
            </For>
          </div>
        </div>

        <div class="customize-section customize-section--footer">
          <a
            class="customize-feedback-card"
            href={FEEDBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackEvent('feedback_clicked', { source: 'customize_menu' })}
          >
            <span class="customize-feedback-icon" aria-hidden="true">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.9"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 9.6 9.6 0 0 1-4-.9L3 21l1.9-5.5a8.38 8.38 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3 8.38 8.38 0 0 1 21 11.5z" />
              </svg>
            </span>
            <span class="customize-feedback-label">{t('feedback.menu')}</span>
            <svg
              class="customize-feedback-arrow"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M7 17L17 7" />
              <path d="M8 7h9v9" />
            </svg>
          </a>
        </div>
      </div>
    </div>
  )
}

export class CustomizeMenu {
  private triggerElement!: HTMLButtonElement

  // Component refreshes replace the DOM node while this controller survives.
  // Always anchor and handle outside clicks against the current button.
  get trigger(): HTMLButtonElement {
    return this.triggerElement
  }
  private menu!: HTMLElement
  private isOpen = false
  private disposeTrigger: (() => void) | null = null
  private disposeMenu: (() => void) | null = null
  private menuWrapper: HTMLDivElement | null = null
  private triggerWrapper: HTMLDivElement | null = null
  private anchorFrame = 0

  private readonly setPianoFocusOn: (v: boolean) => void
  private readonly setRoomSoundOn: (v: boolean) => void
  private readonly setChordOn: (v: boolean) => void
  private readonly chordOnFn: () => boolean
  private readonly setNoteLabelsOn: (v: boolean) => void
  private readonly setIsOpen: (v: boolean) => void
  private readonly setIsSheet: (v: boolean) => void

  private onDocPointer = (e: PointerEvent): void => {
    const target = e.target as Node
    if (this.menu.contains(target)) return
    if (this.trigger.contains(target)) return
    this.close()
  }
  private onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen) {
      e.preventDefault()
      this.close(true)
    }
  }
  private onResize = (): void => {
    if (!this.isOpen) return
    if (this.menu.classList.contains('popover--sheet') || isNarrowViewport()) {
      this.close()
      return
    }
    this.positionUnder()
  }
  // The top strip's responsive/entrance transition can move
  // the trigger after the opening click. Follow its actual screen rectangle
  // while open so the panel never covers its own trigger during that motion.
  private followAnchor = (): void => {
    if (!this.isOpen) return
    if (!this.menu.classList.contains('popover--sheet')) this.positionUnder()
    this.anchorFrame = requestAnimationFrame(this.followAnchor)
  }

  constructor(
    triggerHost: HTMLElement,
    popoverHost: HTMLElement,
    callbacks: CustomizeMenuCallbacks,
  ) {
    const [pianoFocusOn, setPianoFocusOn] = createSignal(false)
    const [roomSoundOn, setRoomSoundOn] = createSignal(false)
    const [chordOn, setChordOn] = createSignal(false)
    const [noteLabelsOn, setNoteLabelsOn] = createSignal(false)
    const [isOpen, setIsOpen] = createSignal(false)
    const [isSheet, setIsSheet] = createSignal(false)

    this.setPianoFocusOn = setPianoFocusOn
    this.setRoomSoundOn = setRoomSoundOn
    this.chordOnFn = chordOn
    this.setChordOn = setChordOn
    this.setNoteLabelsOn = setNoteLabelsOn
    this.setIsOpen = setIsOpen
    this.setIsSheet = setIsSheet

    // Trigger: render into its own wrapper so the host gets exactly our pill
    // and nothing else. We capture the button ref so existing callers can
    // continue treating `.trigger` as a real DOM node.
    const triggerWrapper = document.createElement('div')
    triggerWrapper.style.display = 'contents'
    triggerHost.appendChild(triggerWrapper)
    this.triggerWrapper = triggerWrapper
    this.disposeTrigger = render(
      () => (
        <TriggerView
          isOpen={isOpen}
          onToggle={() => this.toggle()}
          registerEl={(el) => {
            this.triggerElement = el
          }}
        />
      ),
      triggerWrapper,
    )

    const menuWrapper = document.createElement('div')
    popoverHost.appendChild(menuWrapper)
    this.menuWrapper = menuWrapper
    this.disposeMenu = render(
      () => (
        <MenuView
          pianoFocusOn={pianoFocusOn}
          roomSoundOn={roomSoundOn}
          chordOn={chordOn}
          noteLabelsOn={noteLabelsOn}
          isOpen={isOpen}
          isSheet={isSheet}
          onTogglePianoFocus={() => callbacks.onTogglePianoFocus()}
          onToggleRoomSound={() => callbacks.onToggleRoomSound()}
          onToggleChord={() => callbacks.onToggleChord()}
          onToggleNoteLabels={() => callbacks.onToggleNoteLabels()}
          onSelectLocale={(code) => callbacks.onSelectLocale(code)}
          onClose={() => this.close(true)}
          registerEl={(el) => {
            this.menu = el
          }}
        />
      ),
      menuWrapper,
    )
  }

  // ── Public state setters (App pushes the active selection in) ──────────
  setPianoFocus(on: boolean): void {
    this.setPianoFocusOn(on)
  }

  setRoomSound(on: boolean): void {
    this.setRoomSoundOn(on)
  }

  setChord(on: boolean): void {
    this.setChordOn(on)
  }

  setNoteLabels(on: boolean): void {
    this.setNoteLabelsOn(on)
  }

  // ── Open / close ──────────────────────────────────────────────────────
  private toggle(): void {
    this.isOpen ? this.close() : this.open()
  }

  private open(): void {
    if (this.isOpen) return
    this.isOpen = true
    document.body.classList.add('appearance-open')
    this.setIsOpen(true)
    if (isNarrowViewport()) {
      this.setIsSheet(true)
      this.menu.style.top = ''
      this.menu.style.right = ''
      this.menu.style.left = ''
    } else {
      this.setIsSheet(false)
      this.positionUnder()
    }
    // The triggering pointerdown has already finished before this click. Add
    // listeners now, avoiding a deferred callback that could survive close/dispose.
    document.addEventListener('pointerdown', this.onDocPointer)
    document.addEventListener('keydown', this.onKey)
    window.addEventListener('resize', this.onResize)
    this.anchorFrame = requestAnimationFrame(this.followAnchor)
    this.menu.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
  }

  private close(returnFocus = false): void {
    if (!this.isOpen) return
    this.isOpen = false
    document.body.classList.remove('appearance-open')
    cancelAnimationFrame(this.anchorFrame)
    this.anchorFrame = 0
    this.setIsOpen(false)
    this.setIsSheet(false)
    document.removeEventListener('pointerdown', this.onDocPointer)
    document.removeEventListener('keydown', this.onKey)
    window.removeEventListener('resize', this.onResize)
    if (returnFocus) this.trigger.focus({ preventScroll: true })
  }

  private positionUnder(): void {
    const rect = this.trigger.getBoundingClientRect()
    const menuW = this.menu.offsetWidth || 340
    const right = Math.min(
      Math.max(12, window.innerWidth - rect.right),
      Math.max(12, window.innerWidth - menuW - 12),
    )
    const top = rect.bottom + 8
    const rightValue = `${Math.round(right)}px`
    const topValue = `${Math.ceil(top)}px`
    if (this.menu.style.right !== rightValue) this.menu.style.right = rightValue
    if (this.menu.style.top !== topValue) this.menu.style.top = topValue
    const availableHeight = `${Math.max(0, Math.floor(window.innerHeight - top - 12))}px`
    if (this.menu.style.getPropertyValue('--customize-available-height') !== availableHeight) {
      this.menu.style.setProperty('--customize-available-height', availableHeight)
    }
  }

  isChordOn(): boolean {
    return this.chordOnFn()
  }

  dispose(): void {
    this.close()
    this.disposeTrigger?.()
    this.disposeMenu?.()
    this.disposeTrigger = null
    this.disposeMenu = null
    this.triggerWrapper?.remove()
    this.triggerWrapper = null
    this.menuWrapper?.remove()
    this.menuWrapper = null
  }
}
