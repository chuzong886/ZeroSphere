import { expect, test } from '@playwright/test'
import {
  addWater,
  commitLocalFood,
  commitManualFood,
  finishAuxiliaryExercise,
  onboard,
  readLocalEvents
} from './helpers'

test.describe('core local-first flow', () => {
  test('onboarding, water, reload and offline reopen keep local data', async ({ page, context }) => {
    await onboard(page)
    await addWater(page)

    await page.reload()
    await expect(page.getByRole('region', { name: '今日读数' })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: '饮水进度' })).toHaveAttribute(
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
    await expect(page.getByRole('region', { name: '今日读数' })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: '饮水进度' })).toHaveAttribute(
      'aria-valuenow',
      '250'
    )
    await context.setOffline(false)
  })

  test('manual intake commits through preview, receipt and orb summary', async ({ page }) => {
    await onboard(page)
    await commitManualFood(page, '食堂番茄炒蛋')

    await page.goto('/')
    await expect(page.getByText('320kcal', { exact: true })).toBeVisible()
  })

  test('local library search supports exact food with source and portion scaling', async ({ page }) => {
    await onboard(page)
    await commitLocalFood(page, '可乐')

    await page.goto('/')
    await expect(page.getByRole('region', { name: '今日读数' })).toBeVisible()
    await expect(page.getByText('球里还是空的，去进食页放入第一颗。')).toHaveCount(0)
  })

  test('barcode lookup uses the local Open Food Facts fake and keeps provenance', async ({ page }) => {
    await onboard(page)
    await page.goto('/food')
    await page.getByRole('tab', { name: /包装条码/ }).click()
    await page.getByLabel('条码数字').fill('6901234567892')
    await page.getByRole('button', { name: '查询条码' }).click()
    await expect(page.getByRole('heading', { name: '测试可乐' })).toBeVisible()
    await expect(page.getByText('清零实验室', { exact: true })).toBeVisible()

    await page.getByLabel('这次吃了多少').fill('330')
    await page.getByRole('button', { name: '查看成分解剖' }).click()
    await page.getByRole('button', { name: '确认', exact: true }).click()
    const commit = page.getByRole('button', { name: '放入玻璃球' })
    await expect(commit).toBeEnabled({ timeout: 8000 })
    await commit.click()
    await expect(page.getByRole('heading', { name: '已落入今天的玻璃球' })).toBeVisible()
  })

  test('auxiliary exercise burns gradually and is saved', async ({ page }) => {
    await onboard(page)
    await commitManualFood(page)
    await finishAuxiliaryExercise(page)

    await expect(page.getByText('0.1 g', { exact: true })).toBeVisible()
    const firstExercise = (await readLocalEvents(page)).find((event) => event.type === 'exercise')
    const firstPayload = firstExercise?.payload as {
      estimatedKcal?: number
      burnedComponentGrams?: Record<string, number>
    }
    expect(firstPayload.estimatedKcal).toBe(0.6)
    const firstBurnedGrams = Object.values(firstPayload.burnedComponentGrams ?? {})
    expect(firstBurnedGrams).toHaveLength(1)
    expect(firstBurnedGrams[0]).toBeGreaterThan(0)
    expect(firstBurnedGrams[0]).toBeLessThan(5)

    await finishAuxiliaryExercise(page)
    const exercises = (await readLocalEvents(page)).filter((event) => event.type === 'exercise')
    expect(exercises).toHaveLength(2)
    const totalBurned = exercises.reduce((sum, event) => {
      const grams = (event.payload as { burnedComponentGrams?: Record<string, number> }).burnedComponentGrams ?? {}
      return sum + Object.values(grams).reduce((value, amount) => value + amount, 0)
    }, 0)
    expect(totalBurned).toBeGreaterThan(firstBurnedGrams[0])
    expect(totalBurned).toBeLessThan(5)
    await page.goto('/')
    await expect(page.getByText('4 次')).toBeVisible()
  })

  test('cancelling exercise startup keeps the normal orb', async ({ page }) => {
    await onboard(page)
    await page.goto('/exercise')
    await expect(page.locator('canvas[data-active-vessel="planet-ring"]')).toBeVisible()
    await page.getByRole('button', { name: '仅辅助计数' }).click()
    await page.getByRole('button', { name: '取消启动' }).click()
    await page.waitForTimeout(1600)
    await expect(page.locator('canvas[data-active-vessel="planet-ring"]')).toBeVisible()
    await expect(page.locator('canvas[data-active-vessel="planet-ring-fire"]')).toHaveCount(0)
  })

  test('date rollover archives yesterday and history stays immutable', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 10, 27, 9, 0, 0) })
    await onboard(page)
    await addWater(page)
    await commitManualFood(page, '食堂番茄炒蛋')

    await page.clock.setFixedTime(new Date(2026, 10, 28, 9, 0, 0))
    await page.goto('/')
    await expect(page.getByRole('region', { name: '今日读数' })).toBeVisible()
    await expect(page.getByRole('progressbar', { name: '饮水进度' })).toHaveAttribute(
      'aria-valuenow',
      '0'
    )

    await page.goto('/archive')
    await expect(page.getByRole('region', { name: '历史标本' })).toBeVisible()
    const archivedDay = page.getByRole('button', { name: '27 2 条' })
    await archivedDay.click()
    await expect(page.getByText('已封存', { exact: true }).first()).toBeVisible()
    await expect(page.locator('dd').filter({ hasText: /^320 kcal$/ })).toBeVisible()
  })

  test('local export downloads JSON and local clear returns to onboarding', async ({ page }) => {
    await onboard(page)
    await commitManualFood(page)

    await page.goto('/settings')
    await page.getByRole('tab', { name: '数据' }).click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出', exact: true }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^zerosphere-local-\d{4}-\d{2}-\d{2}\.json$/)

    await page.getByRole('button', { name: '清空', exact: true }).click()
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
    await page.getByRole('link', { name: '回到今天' }).click()
    await expect(page.getByRole('button', { name: '建立身体档案' })).toBeVisible()
  })
})