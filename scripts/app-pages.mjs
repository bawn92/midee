// Standalone app pages that Vite builds as extra HTML entries (see
// `APP_PAGES` in vite.config.ts) rather than markdown content. The postbuild
// scripts read this list so these pages get a footer link, an OG banner and a
// sitemap entry like the content pages do.
//
//   modified — sitemap `lastmod`; bump it by hand when the page changes.
//   scene    — which illustration build-og.mjs draws on the banner.

export const APP_PAGES = [
  {
    path: '/music-box-city/',
    title: 'Music Box City',
    label: 'Experiment',
    description:
      'A tiny city on a music-box drum. Every MIDI note is a tower that plucks the steel comb as the drum turns.',
    modified: '2026-12-07',
    scene: 'musicbox',
  },
]
