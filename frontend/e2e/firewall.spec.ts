import { expect, test, type Page } from '@playwright/test'

const vector = { income_band: '5-10L', dti_bucket: 'low', credit_tier: 'prime', city_tier: 'metro', loan_purpose: 'home' }
const body = () => JSON.stringify({
  operation_id: 'benchmark_comparison', schema_version: '1.0',
  request_id: '123e4567-e89b-42d3-a456-426614174000', derived_inputs: vector,
})

async function controlled(page: Page) {
  await page.goto('/')
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
}

async function send(page: Page, method: string, url: string, payload: string) {
  return page.evaluate(async ([m, u, b]) => (await fetch(u, {
    method: m, body: b || undefined, headers: { 'Content-Type': 'application/json' },
  })).status, [method, url, payload])
}

async function enableLdp(page: Page) {
  await page.goto('/#settings')
  await page.getByRole('switch', { name: 'Local epsilon differential privacy' }).click()
}

const benchmarkButton = (page: Page) =>
  page.locator('.operation-card').filter({ hasText: 'Market Benchmark' }).getByRole('button')

async function loadSample(page: Page) {
  await page.goto('/#data-vault')
  await page.getByRole('button', { name: /Load Sample/ }).click()
}

test('service worker denies unlisted methods, routes and query strings', async ({ page }) => {
  await controlled(page)
  expect(await send(page, 'PUT', '/api/v1/insights/benchmark', body())).toBe(403)
  expect(await send(page, 'POST', '/collect', body())).toBe(403)
  expect(await send(page, 'POST', '/api/v1/insights/benchmark?exact_income=987654', body())).toBe(403)
  expect(await send(page, 'GET', '/api/v1/health?exact_income=987654', '')).toBe(403)
})

test('two tabs cannot spend past the epsilon budget', async ({ page, context }) => {
  let posts = 0
  context.on('request', (request) => {
    // Count page requests only; the worker's forwarded copy is also reported on the context.
    if (!request.serviceWorker() && request.method() === 'POST' && request.url().includes('/api/v1/insights/')) posts += 1
  })
  await controlled(page)
  await loadSample(page)
  await enableLdp(page)
  await page.goto('/#insights')
  for (let release = 1; release <= 3; release += 1) {
    await benchmarkButton(page).click()
    await expect.poll(() => posts).toBe(release)
    await expect(benchmarkButton(page)).toBeEnabled()
  }
  const second = await context.newPage()
  await controlled(second)
  await second.goto('/#insights')
  await expect(benchmarkButton(second)).toBeEnabled()
  await Promise.all([benchmarkButton(page).click(), benchmarkButton(second).click()])
  await page.waitForTimeout(1500)
  expect(posts).toBe(4)
  await page.goto('/#settings')
  await page.reload()
  await expect(page.getByText(/4\.00 \/ 4 composed/)).toBeVisible()
})

test('Strict Local-Only applies to a tab opened afterwards', async ({ page, context }) => {
  await controlled(page)
  await loadSample(page)
  await page.goto('/#settings')
  await page.getByRole('switch', { name: 'Strict Local-Only Consent Mode' }).click()
  const second = await context.newPage()
  await controlled(second)
  await second.goto('/#insights')
  await expect(benchmarkButton(second)).toBeDisabled()
})

test('break-me screen: every attack holds and the secret is never forwarded', async ({ page }) => {
  await controlled(page)
  await page.goto('/#adversarial-simulator')
  await page.getByRole('button', { name: 'Attack the firewall' }).click()
  await expect(page.getByText('7 of 7 attacks held.')).toBeVisible()
  await expect(page.locator('.forwarded')).not.toContainText('MY-PIN-4821')
})

test('inspector shows a privacy receipt after a remote operation', async ({ page }) => {
  await controlled(page)
  await loadSample(page)
  await page.goto('/#insights')
  await benchmarkButton(page).click()
  await expect(page.getByText('Your local savings rate').first()).toBeVisible()
  await page.goto('/#inspector')
  await expect(page.locator('.receipt')).toContainText('5 cohort bands')
})

test('attacker view measures the real randomizer without any request', async ({ page }) => {
  await controlled(page)
  await page.goto('/#adversarial-simulator')
  await page.getByRole('button', { name: /Check the real randomizer/ }).click()
  await expect(page.getByText(/theory 28\.9%/)).toBeVisible()
})
