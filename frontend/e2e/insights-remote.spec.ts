import { expect, test } from '@playwright/test'
import {
  boot,
  collectCohortPosts,
  goTo,
  loadSample,
  operationCard,
  runAndExpect,
  SAMPLE_VECTOR,
  UUID_RE,
} from './helpers'

test('benchmark sends exactly the five coarsened fields and never any raw value', async ({ page }) => {
  await boot(page)
  const posts = collectCohortPosts(page)
  await loadSample(page)
  await goTo(page, 'insights')

  const banner = await runAndExpect(page, 'Market Benchmark', /top 50%|top 25%|bottom 50%|bottom 25%/i)
  await expect(banner.locator('.detail-grid')).toContainText('Your Local Savings')
  await expect(banner.locator('.detail-grid')).toContainText('38.8%')

  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0].url).toContain('/api/v1/insights/benchmark')
  const payload = posts[0].payload as Record<string, unknown>
  expect(Object.keys(payload).sort()).toEqual(['derived_inputs', 'operation_id', 'request_id', 'schema_version'])
  expect(payload.operation_id).toBe('benchmark_comparison')
  expect(payload.schema_version).toBe('1.0')
  expect(String(payload.request_id)).toMatch(UUID_RE)
  expect(payload.derived_inputs).toEqual(SAMPLE_VECTOR)

  const serialized = JSON.stringify(payload)
  for (const raw of ['85000', '52000', 'ABCDE1234F', '1234567890']) {
    expect(serialized).not.toContain(raw)
  }
})

test('loan eligibility and rate percentile hit their endpoints and personalise locally', async ({ page }) => {
  await boot(page)
  const posts = collectCohortPosts(page)
  await loadSample(page)
  await goTo(page, 'insights')

  const loan = await runAndExpect(page, 'Loan Eligibility', /₹\d+L–₹\d+L/)
  await expect(loan.locator('.detail-grid')).toContainText('Eligible Lenders')
  await expect(loan.locator('.detail-grid')).not.toContainText('Eligible Lenders—')

  const rate = await runAndExpect(page, 'Rate Percentile', /% p\.a\./)
  await expect(rate.locator('.detail-grid')).toContainText('Applied DTI Adjustment')
  await expect(rate.locator('.detail-grid')).toContainText('Percentile Bracket')
  await expect(rate.locator('.detail-grid')).toContainText('rate')

  await expect.poll(() => posts.length).toBe(2)
  const byOperation = new Map(posts.map((post) => [String((post.payload as Record<string, unknown>)?.operation_id), post]))
  expect(byOperation.has('loan_eligibility')).toBe(true)
  expect(byOperation.has('rate_percentile')).toBe(true)
  expect(byOperation.get('loan_eligibility')?.url).toContain('/api/v1/insights/loan-eligibility')
  expect(byOperation.get('rate_percentile')?.url).toContain('/api/v1/insights/rate-percentile')
  for (const post of posts) {
    expect((post.payload as Record<string, unknown>).derived_inputs).toEqual(SAMPLE_VECTOR)
  }
})

test('public market rates use only a GET with no profile data', async ({ page }) => {
  await boot(page)
  const posts = collectCohortPosts(page)
  await goTo(page, 'insights')

  await page.getByRole('tab', { name: 'Public (1)' }).click()
  const banner = await runAndExpect(page, 'Public Market Rates', /Prime Avg/)
  await expect(banner.locator('.detail-grid')).toContainText('Reference Cohort')
  await expect(banner.locator('.detail-grid')).toContainText('50,000')

  expect(posts).toHaveLength(0)
})

test('a missing utilization value yields an unknown credit tier with a fallback warning', async ({ page }) => {
  await boot(page)
  const posts = collectCohortPosts(page)
  await goTo(page, 'data-vault')
  await page.getByLabel('Monthly Income').fill('85000')
  await page.getByLabel('Monthly Expenses').fill('52000')
  await page.getByLabel('Existing EMI').fill('12000')
  await page.getByLabel('Credit Limit').fill('60000')
  await goTo(page, 'insights')

  await runAndExpect(page, 'Market Benchmark', /top 50%|top 25%|bottom 50%|bottom 25%/i)
  await expect(page.locator('.warning-notice').first()).toContainText('generalizes across tiers')

  await expect.poll(() => posts.length).toBe(1)
  const vector = (posts[0].payload as { derived_inputs: Record<string, string> }).derived_inputs
  expect(vector.credit_tier).toBe('unknown')
})

test('the truthful-vector lock blocks a disjoint city or purpose shift after one send', async ({ page }) => {
  await boot(page)
  const posts = collectCohortPosts(page)
  await loadSample(page)
  await goTo(page, 'insights')

  await runAndExpect(page, 'Market Benchmark', /top 50%|top 25%|bottom 50%|bottom 25%/i)
  await expect.poll(() => posts.length).toBe(1)

  await goTo(page, 'data-vault')
  await page.getByLabel('Loan Purpose').selectOption('home')
  await goTo(page, 'insights')

  const benchmark = operationCard(page, 'Market Benchmark')
  await expect(benchmark).toContainText('Blocked')
  await expect(benchmark).toContainText(/Privacy budget exhausted/)
  await expect(benchmark.getByRole('button', { name: 'Blocked' })).toBeDisabled()
  await expect(page.getByText('Distinct truthful vectors sent:')).toContainText('1')
  expect(posts).toHaveLength(1)
})
