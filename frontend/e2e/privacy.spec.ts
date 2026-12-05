import { expect, test } from '@playwright/test'

const sensitiveValues = {
  pan: 'ZXCVB6789Q',
  income: '987654',
}

async function enterProfile(page: import('@playwright/test').Page) {
  await page.goto('/#/data-vault')
  await page.getByLabel(/PAN Number/).fill(sensitiveValues.pan)
  await page.getByLabel(/Monthly Income/).fill(sensitiveValues.income)
  await page.getByLabel(/Monthly Expenses/).fill('42000')
  await page.getByLabel(/Account Balance/).fill('18000')
  await page.getByLabel(/Credit Limit/).fill('60000')
  await page.getByLabel(/Existing EMI/).fill('12000')
}

test('production shell sends security headers and the service worker blocks raw POST bodies', async ({ page }) => {
  const response = await page.goto('/#/home')
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'")
  await expect(page.getByRole('heading', { name: 'YDU-Shield', exact: true })).toBeVisible()

  const result = await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })
      })
    }
    const response = await fetch('/api/v1/insights/benchmark', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exact_income: 987654 }),
    })
    return { status: response.status, body: await response.text() }
  })

  expect(result.status).toBe(403)
  expect(result.body).toContain('service-worker egress firewall')
})

test('encrypted profile storage never persists raw profile fields', async ({ page }) => {
  await enterProfile(page)
  await expect.poll(async () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ydu-shield-private-vault', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return new Promise<boolean>((resolve, reject) => {
      const request = db.transaction('encrypted-profile').objectStore('encrypted-profile').get('current')
      request.onsuccess = () => resolve(Boolean(request.result))
      request.onerror = () => reject(request.error)
    })
  })).toBe(true)

  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ydu-shield-private-vault', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return new Promise<string>((resolve, reject) => {
      const request = db.transaction('encrypted-profile').objectStore('encrypted-profile').get('current')
      request.onsuccess = () => resolve(JSON.stringify(request.result))
      request.onerror = () => reject(request.error)
    })
  })
  expect(stored).toContain('"version":2')
  expect(stored).not.toContain(sensitiveValues.pan)
  expect(stored).not.toContain(sensitiveValues.income)
})

test('remote cohort request contains only the five coarsened fields', async ({ page }) => {
  await enterProfile(page)
  await page.getByRole('link', { name: 'Insights', exact: true }).click()
  const card = page.locator('.operation-card').filter({ hasText: 'Market Benchmark' })
  const runButton = card.getByRole('button', { name: 'Run' })
  await expect(runButton).toBeEnabled()
  const requestPromise = page.waitForRequest((request) =>
    request.method() === 'POST' && request.url().endsWith('/api/v1/insights/benchmark'),
  )
  await runButton.click()
  const request = await requestPromise
  const body = request.postData() ?? ''
  const payload = JSON.parse(body) as { derived_inputs: Record<string, unknown> }
  expect(Object.keys(payload.derived_inputs).sort()).toEqual([
    'city_tier',
    'credit_tier',
    'dti_bucket',
    'income_band',
    'loan_purpose',
  ])
  expect(body).not.toContain(sensitiveValues.pan)
  expect(body).not.toContain(sensitiveValues.income)
})

test('Strict Local-Only consent blocks remote execution', async ({ page }) => {
  let cohortPosts = 0
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/v1/insights/')) cohortPosts += 1
  })
  await enterProfile(page)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('switch', { name: 'Strict Local-Only Consent Mode' }).click()
  await expect(page.getByRole('switch', { name: 'Strict Local-Only Consent Mode' })).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('link', { name: 'Insights', exact: true }).click()
  const card = page.locator('.operation-card').filter({ hasText: 'Market Benchmark' })
  await expect(card.getByRole('button', { name: 'Blocked' })).toBeDisabled()
  expect(cohortPosts).toBe(0)
})

test('offline queue stores only minimized data and strict consent prevents replay', async ({ page, context }) => {
  let cohortPosts = 0
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/v1/insights/')) cohortPosts += 1
  })
  await enterProfile(page)
  await context.setOffline(true)
  await expect(page.locator('.network-link')).toContainText('Offline')
  await page.getByRole('link', { name: 'Insights', exact: true }).click()
  const card = page.locator('.operation-card').filter({ hasText: 'Market Benchmark' })
  await card.getByRole('button', { name: 'Queue' }).click()
  await expect(page.locator('.queue-card')).toContainText('1 operation')

  const queued = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ydu-shield-offline-queue', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return new Promise<string>((resolve, reject) => {
      const request = db.transaction('queue').objectStore('queue').getAll()
      request.onsuccess = () => resolve(JSON.stringify(request.result))
      request.onerror = () => reject(request.error)
    })
  })
  expect(queued).not.toContain(sensitiveValues.pan)
  expect(queued).not.toContain(sensitiveValues.income)

  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('switch', { name: 'Strict Local-Only Consent Mode' }).click()
  await context.setOffline(false)
  await expect(page.locator('.network-link')).toContainText('Online')
  await page.getByRole('link', { name: 'Insights', exact: true }).click()
  await expect(page.locator('.queue-card')).toContainText('1 operation')
  expect(cohortPosts).toBe(0)
})
