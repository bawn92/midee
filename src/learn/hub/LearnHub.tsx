import { For } from 'solid-js'
import { t } from '../../i18n'
import type { ExerciseCategory, ExerciseDescriptor } from '../core/Exercise'
import type { LearnState } from '../core/LearnState'
import type { LearnProgressStore } from '../core/progress'
import { createMountHandle } from '../ui/mountComponent'
import { StreakRowView } from '../ui/StreakRow'
import { CATALOG } from './catalog'

// Looked up by ExerciseDescriptor.category. Returns the localised label —
// callers read it inline so locale flips swap labels without remount.
export function categoryLabel(cat: ExerciseCategory): string {
  switch (cat) {
    case 'play-along':
      return t('learn.category.playAlong')
    case 'sight-reading':
      return t('learn.category.sightReading')
    case 'ear-training':
      return t('learn.category.earTraining')
    case 'theory':
      return t('learn.category.theory')
    case 'technique':
      return t('learn.category.technique')
    case 'reflection':
      return t('learn.category.reflection')
  }
}

export interface LearnHubOptions {
  progress: LearnProgressStore
  // Reads `loadedMidi` for the Play-Along entry — Learn has its own
  // MIDI store, independent of `AppStore`, so Play's currently-loaded piece
  // never bleeds into the hub CTA.
  learnState: LearnState
  // The hub delegates launching to the controller so it doesn't import the
  // runner directly. Kept as a thin handoff.
  launchExercise: (descriptor: ExerciseDescriptor) => void
  // Opens the unified MIDI picker (file + bundled samples). Sample selection
  // routes through the picker → LearnController.loadSample, which auto-launches
  // Play-Along, so the hub doesn't need a separate sample handler anymore.
  onOpenFilePicker: () => void
}

// Order of the entries after Play along, which always comes first. Categories
// with nothing written yet are named at the foot of the page.
const CATEGORY_ORDER: ExerciseCategory[] = [
  'ear-training',
  'sight-reading',
  'theory',
  'technique',
  'reflection',
]

function PlayAlongEntry(props: LearnHubOptions) {
  const featured = CATALOG.find((d) => d.id === 'play-along')
  if (!featured) return null
  const loaded = () => props.learnState.state.loadedMidi
  // The whole entry is the affordance: upload a MIDI when none is loaded,
  // otherwise start the play-along with the loaded piece.
  const activate = (): void => {
    if (loaded()) props.launchExercise(featured)
    else props.onOpenFilePicker()
  }
  const actionLabel = (): string => {
    const midi = loaded()
    return midi ? t('learn.hub.startWith', { name: midi.name }) : t('learn.hub.uploadMidi')
  }
  return (
    <li>
      <button
        class="lesson lesson--first"
        type="button"
        data-category={featured.category}
        onClick={activate}
      >
        <span class="lesson-title">{featured.title}</span>
        <span class="lesson-blurb">{featured.blurb}</span>
        <span class="lesson-action">{actionLabel()}</span>
      </button>
    </li>
  )
}

function LearnHubView(props: LearnHubOptions) {
  const rest = CATALOG.filter((d) => d.id !== 'play-along').sort(
    (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
  )
  const unwritten = CATEGORY_ORDER.filter((c) => !CATALOG.some((d) => d.category === c))

  return (
    <div class="learn-hub">
      <section class="practice-page">
        <h1 class="practice-title">{t('home.cta.learn.title')}</h1>
        <ul class="lessons">
          <PlayAlongEntry {...props} />
          <For each={rest}>
            {(descriptor) => (
              <li>
                <button
                  class="lesson"
                  type="button"
                  data-category={descriptor.category}
                  onClick={() => props.launchExercise(descriptor)}
                >
                  <span class="lesson-title">{descriptor.title}</span>
                  <span class="lesson-blurb">{descriptor.blurb}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
        <p class="lessons-later">
          {t('learn.hub.comingSoon')}: {unwritten.map(categoryLabel).join(', ')}
        </p>
        <StreakRowView progress={props.progress} />
      </section>
    </div>
  )
}

export const createLearnHub = () => createMountHandle(LearnHubView)
