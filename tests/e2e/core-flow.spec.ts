import { expect, test } from '@playwright/test'
import {
  addWater,
  commitLocalFood,
  commitManualFood,
  finishAuxiliaryExercise,
  onboard
} from './helpers'

test.describe('core local-first flow', () => {
  test('onboarding, water, reload and offline reopen keep local data', async ({ page, context }) => {
    await onboard(page)
    await addWater(page)

    await page.reload()
    await expect(page.getByRole('heading', { name: '今天的玻璃球' })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: '今日饮水进度' })).toHaveAttribute(
      'aria-valuenow',
      '250'
    )

    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.reload()
    await expect
      .poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
        timeout: 15_000
      })
      .toBe(true)

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: '今天的玻璃球' })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: '今日饮水进度' })).toHaveAttribute(
      'aria-valuenow',
      '250'
    )
    await context.setOffline(false)
  })

  test('manual intake commits through preview, receipt and orb summary', async ({ page }) => {
    await onboard(page)
    await commitManualFood(page, '食堂番茄炒蛋')

    await page.goto('/')
    await expect(page.getByText('由已记录食物汇总')).toBeVisible()
    await expect(page.getByText('320 kcal')).toBeVisible()
  })

  test('local library search supports exact food with source and portion scaling', async ({ page }) => {
    await onboard(page)
    await commitLocalFood(page, '可乐')

    await page.goto('/')
    await expect(page.getByText('由已记录食物汇总')).toBeVisible()
    await expect(page.getByText('还没有食物记录')).toHaveCount(0)
  })

  test('barcode lookup uses the local Open Food Facts fake and keeps provenance', async ({ page }) => {
    await onboard(page)
    await page.goto('/food')
    await page.getByLabel('条码数字').fill('6901234567892')
    await page.getByRole('button', { name: '查询条码' }).click()
    await expect(page.getByRole('heading', { name: '测试可乐' })).toBeVisible()
    await expect(page.getByText('Open Food Facts').first()).toBeVisible()
    await expect(page.getByText('清零实验室', { exact: true })).toBeVisible()

    await page.getByLabel('这次吃了多少').fill('330')
    await page.getByRole('button', { name: '查看成分解剖' }).click()
    await page.getByRole('button', { name: '确认进食，生成小票' }).click()
    const commit = page.getByRole('button', { name: '完成小票并放入玻璃球' })
    await expect(commit).toBeEnabled({ timeout: 8000 })
    await commit.click()
    await expect(page.getByRole('heading', { name: '已经落入今天的玻璃球。' })).toBeVisible()
  })

  test('auxiliary exercise is marked separately and saved', async ({ page }) => {
    await onboard(page)
    await finishAuxiliaryExercise(page)

    await page.goto('/')
    await expect(page.getByText('2 次')).toBeVisible()
  })

  test('date rollover archives yesterday and history stays immutable', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 10, 27, 9, 0, 0) })
    await onboard(page)
    await addWater(page)
    await commitManualFood(page, '食堂番茄炒蛋')

    await page.clock.setFixedTime(new Date(2026, 10, 28, 9, 0, 0))
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '今天的玻璃球' })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: '今日饮水进度' })).toHaveAttribute(
      'aria-valuenow',
      '0'
    )

    await page.goto('/archive')
    await expect(page.getByRole('heading', { name: '历史玻璃球库。' })).toBeVisible()
    const archivedDay = page.getByRole('button', { name: /11 月 27 日/ }).first()
    await archivedDay.click()
    await expect(page.getByText('不可变快照')).toBeVisible()
    await expect(page.locator('aside dd').filter({ hasText: /^320 kcal$/ })).toBeVisible()
  })

  test('local export downloads JSON and local clear returns to onboarding', async ({ page }) => {
    await onboard(page)
    await commitManualFood(page)

    await page.goto('/settings')
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出本机 JSON' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^zerosphere-local-\d{4}-\d{2}-\d{2}\.json$/)

    await page.getByRole('button', { name: '清空本机数据' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByPlaceholder('清空').fill('清空')
    await page.getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('本机记录已清空')).toBeVisible()
    await page.goto('/')
    await expect(page.getByRole('button', { name: '建立身体档案' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('button', { name: '建立身体档案' })).toBeVisible()
  })

  test('unknown route shows a recoverable 404 page', async ({ page }) => {
    await page.goto('/this-route-does-not-exist')
    await expect(page.getByRole('heading', { name: '这里没有玻璃球' })).toBeVisible()
    await page.getByRole('link', { name: '回到今天的玻璃球' }).click()
    await expect(page.getByRole('button', { name: '建立身体档案' })).toBeVisible()
  })
})