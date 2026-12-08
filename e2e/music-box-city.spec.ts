import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page, test } from '@playwright/test'

// Smoke test for the standalone /music-box-city/ page (src/musicbox/).
//
// The page mirrors its state onto the root `.mbc` element so the test never has
// to read pixels off the WebGL canvas:
//   data-scene       loading | ready | error   (three.js scene built)
//   data-playing     transport running
//   data-music-time  Transport position in score seconds (updated ~5×/s)
//   data-plucks      notes sounded since load (scheduled pins + live notes)
//   data-live        live mode on
//   data-live-towers towers raised from live notes
//
// `?quality=low` pins the renderer to its cheapest tier; the default tier is
// far too slow on SwiftShader and starves the audio thread.

const FIXTURE_MID = fileURLToPath(new URL('../fixtures/multi-track.mid', import.meta.url))

const number = async (root: Locator, attr: string): Promise<number> =>
  Number.parseFloat((await root.getAttribute(attr)) ?? 'NaN')

async function open(page: Page): Promise<Locator> {
  await page.goto('/music-box-city/?quality=low')
  const root = page.locator('.mbc')
  await expect(page.getByRole('heading', { level: 1, name: 'Music Box City' })).toBeVisible()
  await expect(root).toHaveAttribute('data-scene', 'ready', { timeout: 60_000 })
  await expect(page.locator('.mbc-stage canvas')).toBeVisible()
  return root
}

test.describe('Music Box City', () => {
  test('loads the scene and plays the demo waltz in time', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const root = await open(page)
    await expect(page.locator('.mbc-now')).toHaveText(/waltz/i)

    await page.locator('#mbc-play').click()
    await expect(root).toHaveAttribute('data-playing', 'true')
    await expect.poll(() => number(root, 'data-music-time'), { timeout: 20_000 }).toBeGreaterThan(1)
    await expect.poll(() => number(root, 'data-plucks'), { timeout: 20_000 }).toBeGreaterThan(2)

    await page.locator('#mbc-play').click()
    await expect(root).toHaveAttribute('data-playing', 'false')
    // The readout refreshes every 200 ms; let it catch up with the pause.
    await page.waitForTimeout(400)
    const paused = await number(root, 'data-music-time')
    await page.waitForTimeout(600)
    expect(await number(root, 'data-music-time')).toBeCloseTo(paused, 1)
    expect(errors).toEqual([])
  })

  test('loads a .mid file from the picker', async ({ page }) => {
    const root = await open(page)
    await page.locator('#mbc-file').setInputFiles(FIXTURE_MID)
    await expect(page.locator('.mbc-now')).not.toHaveText(/waltz/i)
    await expect(page.locator('#mbc-source')).toHaveValue('file')
    await page.locator('#mbc-play').click()
    await expect.poll(() => number(root, 'data-plucks'), { timeout: 20_000 }).toBeGreaterThan(0)
  })

  test('live mode raises a tower for each note played', async ({ page }) => {
    const root = await open(page)
    await page.locator('#mbc-live').click()
    await expect(root).toHaveAttribute('data-live', 'true', { timeout: 30_000 })
    for (const key of ['z', 'c', 'b']) await page.keyboard.press(key)
    await expect(root).toHaveAttribute('data-live-towers', '3')
    await expect.poll(() => number(root, 'data-plucks')).toBeGreaterThanOrEqual(3)
    await expect(page.locator('#mbc-source')).toHaveValue('live')

    // Picking the song again leaves live mode and puts it back on the drum.
    await page.locator('#mbc-source').selectOption('demo')
    await expect(root).toHaveAttribute('data-live', 'false')
    await expect(page.locator('.mbc-now')).toHaveText(/waltz/i)
  })

  test('redirects the slashless path to the page', async ({ page }) => {
    const res = await page.goto('/music-box-city')
    expect(res?.ok()).toBe(true)
    expect(new URL(page.url()).pathname).toBe('/music-box-city/')
  })
})
