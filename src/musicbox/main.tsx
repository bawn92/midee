import './musicbox.css'
// Same self-hosted faces as the app shell (see src/main.tsx), minus weights
// this page never uses.
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import { render } from 'solid-js/web'
import { reloadForStaleChunk } from '../core/staleChunk'
import { whenIdle } from '../whenIdle'
import { MusicBoxCityPage } from './MusicBoxCityPage'

window.addEventListener('vite:preloadError', (event) => {
  if (reloadForStaleChunk(event.payload)) event.preventDefault()
})

whenIdle(() => {
  void import('@vercel/analytics').then(({ inject }) => inject())
})

render(() => <MusicBoxCityPage />, document.getElementById('mbc-root')!)
