import { expect, test } from '@playwright/test'
import { onboard } from './helpers'

const ROUTES = ['/', '/food', '/exercise', '/archive', '/settings']

test.use({ hasTouch: true })

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(1)
}

test.describe('responsive and touch-friendly layout', () => {
  test.beforeEach(({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'viewports are exercised once')
    void page
  })

  test('390 px phone keeps every route inside the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await onboard(page)
    for (const route of ROUTES) {
      await page.goto(route)
      await expect(page.locator('#main')).toBeVisible()
      await expectNoHorizontalOverflow(page)
    }
    await expect(page.getByRole('navigation', { name: '移动导航' })).toBeVisible()
    await expect(page.getByRole('complementary', { name: '主导航' })).toBeHidden()
  })

  test('tablet and landscape sizes keep routes usable', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await onboard(page)
    for (const route of ROUTES) {
      await page.goto(route)
      await expect(page.locator('#main')).toBeVisible()
      await expectNoHorizontalOverflow(page)
    }

    await page.setViewportSize({ width: 844, height: 390 })
    for (const route of ROUTES) {
      await page.goto(route)
      await expect(page.locator('#main')).toBeVisible()
      await expectNoHorizontalOverflow(page)
    }
  })

  test('desktop uses the side rail and hides the mobile tab bar', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await onboard(page)
    await expect(page.getByRole('complementary', { name: '主导航' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: '移动导航' })).toBeHidden()
    await expectNoHorizontalOverflow(page)
  })

  test('touch taps work on the mobile tab bar and primary actions', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await onboard(page)
    await page.getByRole('navigation', { name: '移动导航' }).getByRole('link', { name: '进食' }).click()
    await expect(page.getByRole('heading', { name: '吃东西，先把账算清。' })).toBeVisible()
    await page.getByRole('navigation', { name: '移动导航' }).getByRole('link', { name: '今日' }).click()
    await page.getByRole('button', { name: '+250 ml' }).tap()
    await expect(page.getByRole('progressbar', { name: '今日饮水进度' })).toHaveAttribute(
      'aria-valuenow',
      '250'
    )
  })
})