import { expect, test } from '@playwright/test'
import { onboard } from './helpers'

test.describe('keyboard, screen reader and motion preferences', () => {
  test.beforeEach(({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'accessibility is exercised once')
    void page
  })

  test('skip link moves focus to the main region', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '先建立身体档案' })).toBeVisible()
    await page.keyboard.press('Tab')
    const focused = page.locator(':focus')
    await expect(focused).toHaveText('跳到主要内容')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#main$/)
    await expect(page.locator('main#main')).toBeFocused()
  })

  test('modal sheet traps focus, closes with Escape and restores focus', async ({ page }) => {
    await onboard(page)
    const trigger = page.getByRole('button', { name: '自定义' })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator(':focus')).toHaveCount(1)

    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.press('Tab')
      const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))
      expect(inside).toBe(true)
    }

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('screen reader structure exposes names and text alternatives', async ({ page }) => {
    await onboard(page)
    await expect(page.getByRole('status').filter({ hasText: '身体档案已保存' })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: '饮水进度' })).toHaveAttribute(
      'aria-valuemax',
      '2300'
    )
    await page.getByRole('button', { name: '切换到列表视图' }).click()
    const listRegion = page.getByRole('region', { name: '今日成分列表' })
    await expect(listRegion).toBeVisible()
    await expect(page.getByRole('heading', { name: '成分列表' })).toBeVisible()

    await page.goto('/food')
    const tabs = page.getByRole('tab')
    await expect(tabs).toHaveCount(3)
    await expect(page.getByRole('tab', { selected: true })).toHaveCount(1)
    await page.getByRole('tab', { name: /手动录入/ }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('tab', { name: /手动录入/ })).toHaveAttribute('aria-selected', 'true')

    await page.goto('/exercise')
    await expect(page.getByRole('radiogroup', { name: '选择运动项目' })).toBeVisible()
    await expect(page.getByRole('radio', { name: /原地深蹲/ })).toBeVisible()
  })

  test('tabs and primary controls are reachable with the keyboard only', async ({ page }) => {
    await onboard(page)
    await page.goto('/settings')
    await page.getByRole('tab', { name: '偏好' }).click()
    const reduceMotion = page.getByRole('switch', { name: '减少动效' })
    await reduceMotion.focus()
    await page.keyboard.press('Enter')
    await expect(reduceMotion).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Enter')
    await expect(reduceMotion).toHaveAttribute('aria-checked', 'false')

    await page.goto('/food')
    await page.getByRole('tab', { name: /名称查询/ }).focus()
    await page.keyboard.press('Enter')
    const searchButton = page.getByRole('button', { name: '查找' })
    const searchInput = page.getByLabel('食物或饮品名称')
    await searchInput.fill('可乐')
    await expect(searchButton).toBeEnabled()
    await page.keyboard.press('Tab')
    await expect(searchButton).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: /^可乐/ }).first()).toBeVisible()
  })
})

test.describe('reduced motion preference', () => {
  test.use({ reducedMotion: 'reduce' })

  test.beforeEach(({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'motion preference is exercised once')
    void page
  })

  test('respects the operating system preference until the user overrides it', async ({ page }) => {
    await page.goto('/settings')
    await page.getByRole('tab', { name: '偏好' }).click()
    const toggle = page.getByRole('switch', { name: '减少动效' })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await page.reload()
    await page.getByRole('tab', { name: '偏好' }).click()
    await expect(page.getByRole('switch', { name: '减少动效' })).toHaveAttribute('aria-checked', 'true')
  })
})