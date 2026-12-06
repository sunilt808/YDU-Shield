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

test('two tabs replay memoized LDP at 0 cost and cannot double-spend new values', async ({ page, context }) => {
  const sentVectors: Array<Record<string, string>> = []
  context.on('request', (request) => {
    // Count page requests only; the worker's forwarded copy is also reported on the context.
    if (!request.serviceWorker() && request.method() === 'POST' && request.url().includes('/api/v1/insights/')) {
      sentVectors.push((request.postDataJSON() as { derived_inputs: Record<string, string> }).derived_inputs)
    }
  })
  await controlled(page)
  await loadSample(page)
  await enableLdp(page)
  await page.goto('/#insights')

  // First release spends 1.00; repeating the same profile replays the identical memoized vector at 0 cost.
  for (let release = 1; release <= 2; release += 1) {
    await benchmarkButton(page).click()
    await expect.poll(() => sentVectors.length).toBe(release)
    await expect(benchmarkButton(page)).toBeEnabled()
  }
  expect(sentVectors[1]).toEqual(sentVectors[0])
  await page.goto('/#settings')
  await page.reload()
  await expect(page.getByText(/1\.00 \/ 4 composed/)).toBeVisible()

  // Update profile so 4 fields become unseen categories (+0.80 ε: 0-5L, medium DTI, tier1, home) and race two tabs.
  await page.goto('/#data-vault')
  await page.getByLabel('Monthly Income').fill('30000')
  await page.getByLabel('City Tier').selectOption('tier1')
  await page.getByLabel('Loan Purpose').selectOption('home')
  await page.goto('/#insights')
  const second = await context.newPage()
  await controlled(second)
  await second.goto('/#insights')
  await expect(benchmarkButton(second)).toBeEnabled()
  await Promise.all([benchmarkButton(page).click(), benchmarkButton(second).click()])
  await page.waitForTimeout(1500)
  // Second tab either fails closed on stale plan (3 posts) or replays the exact committed draw at 0 cost (4 posts).
  expect([3, 4]).toContain(sentVectors.length)
  if (sentVectors.length === 4) expect(sentVectors[3]).toEqual(sentVectors[2])
  await page.goto('/#settings')
  await page.reload()
  await expect(page.getByText(/1\.80 \/ 4 composed/)).toBeVisible()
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

test('passphrase vault lock deletes the IndexedDB key and locks across reloads', async ({ page }) => {
  await controlled(page)
  await loadSample(page)
  await page.getByLabel('New vault passphrase').fill('my-strong-passphrase')
  await page.getByRole('button', { name: 'Enable Passphrase Lock' }).click()
  await expect(page.getByText('PASSPHRASE ON')).toBeVisible()

  const storageState = await page.evaluate(async () => {
    const readOne = (dbName: string, storeName: string, key: string) => new Promise<unknown>((resolve, reject) => {
      const open = indexedDB.open(dbName, 1)
      open.onsuccess = () => {
        const req = open.result.transaction(storeName).objectStore(storeName).get(key)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      }
      open.onerror = () => reject(open.error)
    })
    return {
      idbKey: await readOne('ydu-shield-crypto-keys', 'keys', 'vault-aes-256'),
      envelope: await readOne('ydu-shield-private-vault', 'encrypted-profile', 'current'),
    }
  })
  expect(storageState.idbKey).toBeUndefined()
  expect((storageState.envelope as { version: number }).version).toBe(3)

  await page.reload()
  await page.goto('/#data-vault')
  await expect(page.getByText('Vault Locked (PBKDF2-SHA-256)')).toBeVisible()
  await page.getByLabel('Vault passphrase').fill('wrong-passphrase')
  await page.getByRole('button', { name: 'Unlock Vault' }).click()
  await expect(page.getByRole('alert')).toContainText('Incorrect passphrase')

  await page.getByLabel('Vault passphrase').fill('my-strong-passphrase')
  await page.getByRole('button', { name: 'Unlock Vault' }).click()
  await expect(page.getByText('PASSPHRASE ON')).toBeVisible()
  await expect(page.getByLabel(/Monthly Income/)).toHaveValue('85000')
})
