import { expect, test } from '@playwright/test'
import {
  addWaterPending,
  commitManualFood,
  enableSync,
  onboard,
  queueConflictingEvent
} from './helpers'

test.describe('cloud sync against the local fake function', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'cloud sync is verified once on desktop')
    await page.request.post('/__local/control', { data: { action: 'reset' } })
  })

  test('the preview app talks to a real same-origin function', async ({ request }) => {
    const response = await request.get('/functions/v1/app/api/health')
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(body.ok).toBe(true)
    expect(body.data.database).toBe('ok')
  })

  test('login, merge, manual sync, cloud export and delete stay explicit', async ({ page }) => {
    await page.request.post('/__local/control', { data: { action: 'guest' } })
    await onboard(page)
    await commitManualFood(page)

    await page.goto('/settings')
    await page.getByRole('tab', { name: '同步' }).click()
    await expect(page.getByText('未检测到 Qoder 登录。', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '使用 Qoder 账号登录' }).click()
    await expect(page).toHaveURL(/\/settings$/)
    await page.getByRole('tab', { name: '同步' }).click()
    await expect(page.getByText('已登录，尚未关联云同步')).toBeVisible({ timeout: 10_000 })

    await page.getByRole('button', { name: '合并本机记录并启用' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByText('1 条事件')).toBeVisible()
    await page.getByRole('button', { name: '合并并启用同步' }).click()
    await expect(page.getByText('已启用 Qoder 云同步，两端记录已合并。')).toBeVisible()
    await expect(page.getByRole('button', { name: '立即同步' })).toBeVisible()

    await addWaterPending(page)
    await page.goto('/settings')
    await page.getByRole('tab', { name: '同步' }).click()
    await page.getByRole('button', { name: '立即同步' }).click()
    await expect(page.getByRole('status').filter({ hasText: '已与 Qoder 账号同步' })).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出云端记录' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^zerosphere-cloud-\d{4}-\d{2}-\d{2}\.json$/)

    await page.getByRole('tab', { name: '数据' }).click()
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByPlaceholder('删除').fill('删除')
    await page.getByRole('button', { name: '确认删除' }).click()
    await expect(page.getByText('云端数据已删除。本机记录不受影响。', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: '同步' }).click()
    await page.getByRole('button', { name: '停用同步' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: '确认停用' }).click()
    await expect(
      page.getByText('已停用云同步。本机记录仍在，之后可以重新登录并合并。')
    ).toBeVisible()
    await expect(page.getByRole('button', { name: '合并本机记录并启用' })).toBeVisible()
  })

  test('a conflicting cloud version is surfaced, acknowledged and retried', async ({ page }) => {
    await page.request.post('/__local/control', { data: { action: 'reset' } })
    await onboard(page)
    await commitManualFood(page)
    await enableSync(page)

    await queueConflictingEvent(page)
    await page.getByRole('button', { name: '立即同步' }).click()
    await expect(page.getByText('需要确认').first()).toBeVisible()
    await expect(page.getByText('云端和本机存在不同版本，本机版本被保留。', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '清除提示', exact: true }).click()
    await expect(page.getByText('已清除冲突提示。本机版本仍然保留。')).toBeVisible()

    await addWaterPending(page)
    await page.goto('/settings')
    await page.getByRole('tab', { name: '同步' }).click()
    let aborted = false
    await page.route('**/api/sync/apply', async (route) => {
      if (!aborted) {
        aborted = true
        await route.abort('failed')
        return
      }
      await route.continue()
    })
    await page.getByRole('button', { name: '立即同步' }).click()
    await expect(page.getByText('网络连接不可用').first()).toBeVisible()
    await expect(page.getByText('等待上传').first()).toBeVisible()

    await page.getByRole('button', { name: '立即同步' }).click()
    await expect(page.getByRole('status').filter({ hasText: '已与 Qoder 账号同步' })).toBeVisible()
    await expect(page.locator('dd').filter({ hasText: /^0$/ }).first()).toBeVisible()
  })
})