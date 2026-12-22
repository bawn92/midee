import { expect, type Page, test } from '@playwright/test'

async function gotoHome(page: Page): Promise<void> {
  await page.goto('/?lang=en')
  await expect(page.locator('#home-open')).toBeVisible()
}

test.describe('Keyboard range', () => {
  test('home hides the control; play and live can move and resize the window', async ({
    page,
  }) => {
    await gotoHome(page)
    await expect(page.locator('#kbd-range')).toHaveClass(/kbd-range--hidden/)

    await page.locator('.song-pick').first().click()
    await expect(page.locator('#hud .btn-play')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-room', 'club')
    const range = page.locator('#kbd-range')
    await expect(range).toBeVisible()
    await expect(range).not.toHaveClass(/kbd-range--hidden/)
    await expect(page.locator('.kbd-range-notes')).toHaveText('A0–C8')
    await expect(page.locator('#kbd-range-band')).toBeHidden()

    await page.locator('#kbd-range-label').click()
    await expect(range).toHaveClass(/kbd-range--open/)
    await expect(page.getByText('Drag to move, edges to resize, or click a key')).toBeVisible()
    await page.locator('.kbd-range-preset', { hasText: /^24$/ }).click()
    await expect(page.locator('.kbd-range-notes')).toHaveText('C3–B4')
    await expect(page.locator('#kbd-range-band')).toBeVisible()
    await expect(page.locator('.kbd-range-band-move')).toHaveAttribute(
      'aria-label',
      'Drag to move the keyboard range. The side edges resize it.',
    )

    await page.locator('#ts-home').click()
    await page.locator('#home-live').click()
    await expect(page.locator('html')).toHaveAttribute('data-room', 'winter')
    await expect(range).toBeVisible()
    await expect(range).not.toHaveClass(/kbd-range--hidden/)
    await expect(page.locator('.kbd-range-notes')).toHaveText('C3–B4')
    await expect(page.locator('#kbd-range-band')).toBeVisible()
  })
})
