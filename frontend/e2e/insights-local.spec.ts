import { expect, test } from '@playwright/test'
import {
  boot,
  collectCohortPosts,
  goTo,
  loadSample,
  operationCard,
  runAndExpect,
  SAMPLE,
} from './helpers'

test('all five local operations compute exact values without any network request', async ({ page }) => {
  await boot(page)
  const posts = collectCohortPosts(page)
  await loadSample(page)
  await goTo(page, 'insights')

  await runAndExpect(page, 'Monthly Budget', /₹33,000/)
  await runAndExpect(page, 'Savings Rate', /38\.8%/)
  await runAndExpect(page, 'DTI Ratio', /14\.1%/)
  await runAndExpect(page, 'Tax Estimate', /₹41,080/)
  await runAndExpect(page, 'Credit Utilization', /20\.0%/)

  for (const label of ['Monthly Budget', 'Savings Rate', 'DTI Ratio', 'Tax Estimate', 'Credit Utilization']) {
    await expect(operationCard(page, label)).toContainText('Local Only')
    await expect(operationCard(page, label)).toContainText('LOCAL')
  }
  expect(posts).toHaveLength(0)
})

test('an empty vault blocks local and cohort cards but allows the zero-input public reference', async ({ page }) => {
  await boot(page)
  await goTo(page, 'insights')

  await expect(page.locator('.operation-card')).toHaveCount(9)
  for (const label of ['Monthly Budget', 'Savings Rate', 'DTI Ratio', 'Tax Estimate', 'Credit Utilization', 'Market Benchmark', 'Loan Eligibility', 'Rate Percentile']) {
    const card = operationCard(page, label)
    await expect(card).toContainText('Blocked')
    await expect(card.getByRole('button', { name: 'Blocked' })).toBeDisabled()
  }

  const publicCard = operationCard(page, 'Public Market Rates')
  await expect(publicCard.getByRole('button', { name: 'Run' })).toBeEnabled()
})

test('mode filter tabs slice the operation grid by count', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'insights')

  const tabs = page.getByRole('tablist', { name: 'Filter operations by execution mode' })
  const cases: Array<[string, number]> = [
    ['All (9)', 9],
    ['Local Only (5)', 5],
    ['Minimized Cohort (3)', 3],
    ['Public (1)', 1],
  ]
  for (const [name, count] of cases) {
    await tabs.getByRole('tab', { name }).click()
    await expect(tabs.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.operation-card')).toHaveCount(count)
  }
})

test('custom profile values flow through each local calculator', async ({ page }) => {
  await boot(page)
  await goTo(page, 'data-vault')
  await page.getByLabel('Monthly Income').fill('100000')
  await page.getByLabel('Monthly Expenses').fill('40000')
  await page.getByLabel('Existing EMI').fill('20000')
  await page.getByLabel('Credit Limit').fill('50000')
  await page.getByLabel('Credit Outstanding').fill('30000')
  await page.getByLabel('Eligible Tax Deductions').fill('0')
  await goTo(page, 'insights')

  await runAndExpect(page, 'Monthly Budget', /₹60,000/)
  await runAndExpect(page, 'Savings Rate', /60\.0%/)
  await runAndExpect(page, 'DTI Ratio', /20\.0%/)
  await runAndExpect(page, 'Tax Estimate', /₹71,500/)
  await runAndExpect(page, 'Credit Utilization', /60\.0%/)
})

test('public market rates need no profile and report reference cohort figures', async ({ page }) => {
  await boot(page)
  await goTo(page, 'insights')

  await page.getByRole('tab', { name: 'Public (1)' }).click()
  await expect(operationCard(page, 'Public Market Rates')).toContainText('Remote Safe')

  const banner = await runAndExpect(page, 'Public Market Rates', /Prime Avg/)
  await expect(banner.locator('.detail-grid')).toContainText('50,000')
  await expect(banner).toContainText('zero personal or derived fields transmitted')
})

test('sample profile renders the exact derived vector in previews', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'insights')

  const preview = page.locator('.card').filter({ hasText: '5-field Minimization Preview' })
  for (const [field, value] of Object.entries({
    income_band: SAMPLE.income === '85000' ? '10-20L' : '',
    dti_bucket: 'low',
    credit_tier: 'prime',
    city_tier: 'metro',
    loan_purpose: 'personal',
  })) {
    await expect(preview).toContainText(field)
    await expect(preview).toContainText(value)
  }
})
