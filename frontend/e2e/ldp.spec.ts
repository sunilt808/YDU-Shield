import { expect, test } from '@playwright/test'

import { waitForController } from './helpers'

const report = {
  income_band: '10-20L',
  dti_bucket: 'medium',
  credit_tier: 'near-prime',
  city_tier: 'tier1',
  loan_purpose: 'education',
}

test('production service worker permits minimized LDP batches and returns debiased marginals', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))

  const response = await page.evaluate(async (reports) => {
    const result = await fetch('/api/v1/ldp/aggregate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schema_version: '1.0', epsilon_total: 1, reports }),
      credentials: 'omit',
    })
    return { status: result.status, body: await result.json() }
  }, Array.from({ length: 50 }, () => report))

  expect(response.status).toBe(200)
  expect(response.body.result.estimator).toBe('unbiased_kary_randomized_response_marginal_counts')
  expect(response.body.result.report_count).toBe(50)
  expect(response.body.result.marginals.income_band.categories['10-20L'].estimated_count).toBeGreaterThan(0)
})

test('production service worker rejects raw fields in an LDP report batch', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))

  const response = await page.evaluate(async (reports) => {
    const result = await fetch('/api/v1/ldp/aggregate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schema_version: '1.0', epsilon_total: 1, reports }),
      credentials: 'omit',
    })
    return { status: result.status, body: await result.json() }
  }, Array.from({ length: 50 }, () => ({ ...report, exact_income: 85_000 })))

  expect(response.status).toBe(403)
  expect(response.body.detail).toContain('LDP egress firewall')
})

test('opt-in local randomized response is applied before the cohort request and accounted', async ({ page }) => {
  await page.goto('/#data-vault')
  await waitForController(page)
  await page.getByRole('button', { name: /Load Sample/ }).click()
  await page.goto('/#settings')
  await page.getByRole('switch', { name: 'Local epsilon differential privacy' }).click()
  await page.goto('/#insights')
  await expect(page.locator('.network-link')).not.toContainText('API Offline')

  const requestPromise = page.waitForRequest((request) =>
    request.url().endsWith('/api/v1/insights/benchmark') && request.method() === 'POST',
  )
  await page.locator('.operation-card').filter({ hasText: 'Market Benchmark' }).getByRole('button').click()
  const request = await requestPromise
  const payload = request.postDataJSON()

  expect(payload).toHaveProperty('derived_inputs')
  expect(payload).not.toHaveProperty('exact_income')
  await expect(page.getByText(/Local randomized response enabled/)).toBeVisible()
  await page.goto('/#settings')
  await expect(page.getByText(/1\.00 \/ 4 composed ε used/)).toBeVisible()
})
