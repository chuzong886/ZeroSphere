import { expect, type Page } from '@playwright/test'

export async function onboard(page: Page, weight = 65) {
  await page.goto('/')
  await page.getByLabel('生理性别').selectOption('male')
  await page.getByLabel('年龄').fill('21')
  await page.getByLabel('身高').fill('175')
  await page.getByLabel('体重').fill(String(weight))
  await page.getByRole('button', { name: '建立身体档案' }).click()
  await expect(page.getByRole('region', { name: '今日读数' })).toBeVisible()
}

export async function addWater(page: Page) {
  await page.getByRole('button', { name: '加 250 毫升水' }).click()
  await expect(page.getByRole('progressbar', { name: '饮水进度' })).toHaveAttribute(
    'aria-valuenow',
    '250'
  )
}

export async function commitManualFood(page: Page, name = '食堂番茄炒蛋') {
  await page.goto('/food')
  await page.getByRole('tab', { name: /手动录入/ }).click()
  await page.getByLabel('食物或饮品名称').fill(name)
  await page.getByLabel('份量').fill('250')
  await page.getByRole('button', { name: '下一步' }).click()
  await page.getByLabel('热量').fill('320')
  await page.getByLabel('糖').fill('8')
  await page.getByLabel('脂肪').fill('18')
  await page.getByRole('button', { name: '生成解剖预览' }).click()
  await expect(page.getByRole('heading', { name: /成分解剖/ })).toBeVisible()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  const commit = page.getByRole('button', { name: '放入玻璃球' })
  await expect(commit).toBeEnabled({ timeout: 20_000 })
  await commit.click()
  await expect(page.getByRole('heading', { name: '已落入今天的玻璃球' })).toBeVisible()
}

export async function commitLocalFood(page: Page, query = '可乐') {
  await page.goto('/food')
  await page.getByRole('tab', { name: /名称查询/ }).click()
  await page.getByLabel('食物或饮品名称').fill(query)
  await page.getByRole('button', { name: '查找' }).click()
  await page.getByRole('button', { name: new RegExp(`^${query}`) }).first().click()
  await page.getByLabel('这次吃了多少').fill('330')
  await page.getByRole('button', { name: '查看成分解剖' }).click()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  const commit = page.getByRole('button', { name: '放入玻璃球' })
  await expect(commit).toBeEnabled({ timeout: 20_000 })
  await commit.click()
  await expect(page.getByRole('heading', { name: '已落入今天的玻璃球' })).toBeVisible()
}

export async function commitBarcodeFood(page: Page, barcode = '6901234567892') {
  await page.goto('/food')
  await page.getByRole('tab', { name: /包装条码/ }).click()
  await page.getByLabel('条码数字').fill(barcode)
  await page.getByRole('button', { name: '查询条码' }).click()
  await expect(page.getByRole('heading', { name: '测试可乐' })).toBeVisible()
  await page.getByLabel('这次吃了多少').fill('330')
  await page.getByRole('button', { name: '查看成分解剖' }).click()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  const commit = page.getByRole('button', { name: '放入玻璃球' })
  await expect(commit).toBeEnabled({ timeout: 20_000 })
  await commit.click()
  await expect(page.getByRole('heading', { name: '已落入今天的玻璃球' })).toBeVisible()
}

export async function finishAuxiliaryExercise(page: Page) {
  await page.goto('/exercise')
  await expect(page.locator('canvas[data-active-vessel="planet-ring"]')).toBeVisible()
  await page.getByRole('radio', { name: /原地深蹲/ }).click()
  await page.getByRole('button', { name: '仅辅助计数' }).click()
  const aux = page.getByRole('button', { name: '辅助 +1' })
  await expect(aux).toBeVisible()
  await expect(page.locator('canvas[data-active-vessel="planet-ring-fire"]')).toBeVisible()
  await aux.click()
  await aux.click()
  await page.getByRole('button', { name: '结束运动' }).click()
  await expect(page.getByText('辅助标记', { exact: true })).toBeVisible()
  await expect(page.getByText('✓ 已保存', { exact: true })).toBeVisible()
  await expect(page.locator('canvas[data-active-vessel="planet-ring"]')).toBeVisible()
}

export async function enableSync(page: Page) {
  await page.goto('/settings')
  await page.getByRole('tab', { name: '同步' }).click()
  await page.getByRole('button', { name: '合并本机记录并启用' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: '合并并启用同步' }).click()
  await expect(page.getByRole('button', { name: '立即同步' })).toBeVisible()
  await expect(page.getByText('本地用户 A').first()).toBeVisible()
}

export async function addWaterPending(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: '加 250 毫升水' }).click()
  await expect(page.getByRole('progressbar', { name: '饮水进度' })).toHaveAttribute(
    'aria-valuenow',
    '250'
  )
}

export async function queueConflictingEvent(page: Page) {
  await page.evaluate(async () => {
    const open = indexedDB.open('zerosphere')
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const events = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
      const request = db.transaction('events').objectStore('events').getAll()
      request.onsuccess = () => resolve(request.result as Array<Record<string, unknown>>)
      request.onerror = () => reject(request.error)
    })
    const event = events.find((item) => item.type === 'intake')
    if (!event) throw new Error('no intake event to conflict')
    const payload = { ...(event.payload as Record<string, unknown>) }
    payload.caloriesKcal = Number(payload.caloriesKcal ?? 0) + 50
    const operation = {
      operationId: crypto.randomUUID(),
      kind: 'event',
      entityId: event.id,
      entityUpdatedAt: event.occurredAt,
      payload: {
        localDate: event.localDate,
        type: event.type,
        occurredAt: event.occurredAt,
        payload
      },
      createdAt: new Date().toISOString(),
      status: 'pending',
      attempts: 0
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('outbox', 'readwrite')
      tx.objectStore('outbox').put(operation)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
}

export async function readLocalEvents(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(async () => {
    const open = indexedDB.open('zerosphere')
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const events = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
      const request = db.transaction('events').objectStore('events').getAll()
      request.onsuccess = () => resolve(request.result as Array<Record<string, unknown>>)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return events
  })
}