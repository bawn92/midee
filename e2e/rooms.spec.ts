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
