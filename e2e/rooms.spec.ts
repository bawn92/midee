import { expect, type Page, test } from '@playwright/test'

// What you do decides the room (App.enterRoom writes it to <html data-room>):
// files play in the club, playing live and practising happen at home in winter.

const room = (page: Page) => page.locator('html')

async function gotoHome(page: Page): Promise<void> {
  await page.goto('/?lang=en')
  await expect(page.locator('#home-open')).toBeVisible()
}

test.describe('Rooms', () => {
  test('home is the club; the key and the book lead to the winter room', async ({ page }) => {
    await gotoHome(page)
    await expect(room(page)).toHaveAttribute('data-room', 'club')

    await page.locator('#home-live').click()
    await expect(room(page)).toHaveAttribute('data-room', 'winter')

    await page.locator('#ts-home').click()
    await expect(room(page)).toHaveAttribute('data-room', 'club')

    await page.locator('#home-learn').click()
    await expect(page.locator('.lesson--first')).toBeVisible()
    await expect(room(page)).toHaveAttribute('data-room', 'winter')
  })

  test('a song from the set list plays in the club', async ({ page }) => {
    await gotoHome(page)
    await page.locator('.song-pick').first().click()
    await expect(page.locator('#dropzone')).toHaveClass(/dz--hidden/)
    await expect(page.locator('#hud .btn-play')).toBeVisible()
    await expect(room(page)).toHaveAttribute('data-room', 'club')
  })

  test('room sound is one setting, shown on home and in Settings, and is remembered', async ({
    page,
  }) => {
    await gotoHome(page)
    const sound = page.locator('#home-sound')
    await expect(sound).toHaveAttribute('aria-pressed', 'true')
    await sound.click()
    await expect(sound).toHaveAttribute('aria-pressed', 'false')

    await page.reload()
    await expect(sound).toHaveAttribute('aria-pressed', 'false')
    await page.locator('#ts-customize').click()
    const setting = page.getByRole('button', { name: /Room sound/ }).last()
    await expect(setting).toHaveAttribute('aria-pressed', 'false')
    await setting.click()
    await expect(sound).toHaveAttribute('aria-pressed', 'true')
  })

  test('piano focus moves in to the keys of the piece, and is remembered', async ({ page }) => {
    const keys = () =>
      page.evaluate(() =>
        Number.parseFloat(document.documentElement.style.getPropertyValue('--keyboard-h')),
      )
    const focus = page.locator('#ts-focus')

    await gotoHome(page)
    await expect(focus).toBeHidden()
    const bench = await keys()

    // The Bach prelude keeps to the middle of the keyboard.
    await page.locator('.song-pick').nth(2).click()
    await expect(page.locator('#hud .btn-play')).toBeVisible()
    await expect(focus).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('f')
    await expect(focus).toHaveAttribute('aria-pressed', 'true')
    await expect(room(page)).toHaveAttribute('data-piano-focus', '')
    await expect.poll(keys).toBeGreaterThan(bench)

    // Nothing to focus on at the door, so the room comes back by itself.
    await page.locator('#ts-home').click()
    await expect(room(page)).not.toHaveAttribute('data-piano-focus')
    await expect.poll(keys).toBe(bench)

    await page.reload()
    await page.locator('#home-live').click()
    await expect(room(page)).toHaveAttribute('data-piano-focus', '')
    await expect.poll(keys).toBeGreaterThan(bench)
    await page.locator('#ts-customize').click()
    await page.getByRole('button', { name: /^Piano focus Move/ }).click()
    await expect(room(page)).not.toHaveAttribute('data-piano-focus')
    await expect.poll(keys).toBe(bench)
  })

  test('preferences saved by the old themes are ignored', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      localStorage.setItem('midee.theme', 'neon')
      localStorage.setItem('midee.themeIndex', '3')
      localStorage.setItem('midee.particle', 'embers')
    })
    await gotoHome(page)
    await expect(room(page)).toHaveAttribute('data-room', 'club')
    expect(errors).toEqual([])
  })
})
