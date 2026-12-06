import { expect, test } from '@playwright/test'
import {
  boot,
  collectCohortPosts,
  goTo,
  loadSample,
  operationCard,
  openSwitch,
  seedRecord,
} from './helpers'

const ALLOWED: Record<string, string[]> = {
  income_band: ['0-5L', '5-10L', '10-20L', '20L+'],
  dti_bucket: ['low', 'medium', 'high'],
  credit_tier: ['unknown', 'prime', 'near-prime', 'subprime'],
  city_tier: ['metro', 'tier1', 'tier2'],
  loan_purpose: ['home', 'vehicle', 'education', 'personal', 'business'],
}

test('LDP memo replays the identical randomized vector at zero extra epsilon', async ({ page }) => {
  await boot(page)
  const posts = collectCohortPosts(page)
  await loadSample(page)
  await goTo(page, 'settings')
  await openSwitch(page, 'Local epsilon differential privacy')
  await goTo(page, 'insights')

  const card = operationCard(page, 'Market Benchmark')
  await card.getByRole('button', { name: 'Run' }).click()
  await expect.poll(() => posts.length).toBe(1)
  await expect(page.locator('.result-banner')).toContainText('Local randomized response enabled')

  await expect(page.getByText('Distinct truthful vectors sent:')).toContainText('0')

  await expect(card.getByRole('button', { name: 'Run' })).toBeEnabled()
  await card.getByRole('button', { name: 'Run' }).click()
  await expect.poll(() => posts.length).toBe(2)

  const first = (posts[0].payload as { derived_inputs: unknown }).derived_inputs
  const second = (posts[1].payload as { derived_inputs: unknown }).derived_inputs
  expect(second).toEqual(first)

  await goTo(page, 'settings')
  await expect(page.getByText(/composed ε used/)).toContainText('1.00 / 4')
})

test('a seeded near-exhausted epsilon budget blocks the release before egress', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'settings')
  await openSwitch(page, 'Local epsilon differential privacy')
  await seedRecord(page, 'ydu-shield-epsilon-budget', 'accounting', 'cohort-releases', { version: 1, spent: 3.9 })
  await goTo(page, 'insights')

  const posts = collectCohortPosts(page)
  await operationCard(page, 'Market Benchmark').getByRole('button', { name: 'Run' }).click()

  await expect(page.locator('.notice.error-notice')).toContainText(/epsilon budget/i)
  await expect(page.locator('.result-banner')).toContainText(/epsilon budget/i)
  expect(posts).toHaveLength(0)
})

test('an offline cohort request queues and drains exactly once after reconnect', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  const posts = collectCohortPosts(page)
  await goTo(page, 'insights')

  await page.context().setOffline(true)
  await expect(page.locator('.network-link')).toContainText('Offline — Local & Queue')

  const card = operationCard(page, 'Market Benchmark')
  await card.getByRole('button', { name: 'Queue' }).click()
  await expect(page.locator('.queue-card')).toContainText('1 operation queued')
  expect(posts).toHaveLength(0)

  await page.context().setOffline(false)
  await expect.poll(() => posts.length, { timeout: 20_000 }).toBe(1)
  await expect(page.locator('.queue-card')).toHaveCount(0, { timeout: 15_000 })

  const vector = (posts[0].payload as { derived_inputs: Record<string, string> }).derived_inputs
  expect(Object.keys(vector).sort()).toEqual(['city_tier', 'credit_tier', 'dti_bucket', 'income_band', 'loan_purpose'])
})

test('cover traffic sends one or two unrelated decoys that cost no epsilon', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  const posts = collectCohortPosts(page)
  await goTo(page, 'settings')
  await openSwitch(page, 'Cover traffic')
  await goTo(page, 'insights')

  await operationCard(page, 'Market Benchmark').getByRole('button', { name: 'Run' }).click()
  await expect.poll(() => posts.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2)
  await page.waitForTimeout(3500)

  const decoys = posts.slice(1)
  expect(decoys.length).toBeGreaterThanOrEqual(1)
  expect(decoys.length).toBeLessThanOrEqual(2)
  for (const decoy of decoys) {
    const vector = (decoy.payload as { derived_inputs: Record<string, string> }).derived_inputs
    expect(Object.keys(vector).sort()).toEqual(['city_tier', 'credit_tier', 'dti_bucket', 'income_band', 'loan_purpose'])
    for (const [field, allowed] of Object.entries(ALLOWED)) {
      expect(allowed).toContain(vector[field])
    }
  }

  await goTo(page, 'settings')
  await expect(page.getByText(/Decoys sent this session:/)).toContainText(/Decoys sent this session: [12]/)
  await expect(page.getByText(/composed ε used/)).toContainText('0.00 / 4')
})
