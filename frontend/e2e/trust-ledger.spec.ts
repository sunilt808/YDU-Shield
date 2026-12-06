import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import {
  boot,
  goTo,
  loadSample,
  operationCard,
  openSwitch,
  runAndExpect,
} from './helpers'

test('inspector shows an empty state before any operation runs', async ({ page }) => {
  await boot(page)
  await goTo(page, 'inspector')

  await expect(page.getByText('No operation run yet')).toBeVisible()
  await page.getByRole('button', { name: 'Go to Insights' }).click()
  await expect(page.locator('.crumb strong')).toHaveText('Insights')
})

test('a local operation shows a receipt with nothing transmitted', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'insights')
  await runAndExpect(page, 'Monthly Budget', /₹33,000/)
  await goTo(page, 'inspector')

  await expect(page.getByRole('heading', { name: /Full trace of last operation: Monthly Budget/ })).toBeVisible()
  const receipt = page.locator('.receipt')
  await expect(receipt).toContainText('Where it ran')
  await expect(receipt).toContainText('In your browser')
  await expect(receipt).toContainText('Computed entirely from your own values')
  await expect(page.locator('.decision-card')).toContainText('Transmitted Fields')
  await expect(page.locator('.decision-card')).toContainText('None ✓')
  await expect(page.locator('.raw-panel')).toHaveCount(0)
  await expect(page.locator('.wire-panel')).toHaveCount(0)
})

test('a remote operation shows raw vs wire values, payload, response, and copies JSON', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await boot(page)
  await loadSample(page)
  await goTo(page, 'insights')
  await runAndExpect(page, 'Market Benchmark', /top 50%|top 25%|bottom 50%|bottom 25%/i)
  await goTo(page, 'inspector')

  const receipt = page.locator('.receipt')
  await expect(receipt).toContainText('Bands computed in your browser, lookup on the server')
  await expect(receipt).toContainText('5 cohort bands')

  const raw = page.locator('.raw-panel')
  await expect(raw).toContainText('exact_income')
  await expect(raw).toContainText('₹85,000/mo')

  const wire = page.locator('.wire-panel')
  await expect(wire).toContainText('income_band')
  await expect(wire).toContainText('10-20L')

  await expect(page.getByText('Exact Outbound Payload (JSON)')).toBeVisible()
  await expect(page.getByText('Server Response (computed from coarsened vector)')).toBeVisible()

  await page.getByRole('button', { name: /Copy JSON/ }).click()
  await expect(page.getByRole('button', { name: /Copied!/ })).toBeVisible()
  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  const copied = JSON.parse(clipboard) as Record<string, unknown>
  expect(copied.operation_id).toBe('benchmark_comparison')
  expect(copied.derived_inputs).toMatchObject({ income_band: '10-20L', city_tier: 'metro' })
})

test('audit log verifies the chain and filters by decision and search text', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'insights')
  await runAndExpect(page, 'Monthly Budget', /₹33,000/)
  await operationCard(page, 'Market Benchmark').getByRole('button', { name: 'Run' }).click()
  await expect(page.locator('.result-banner .result-banner-top small')).toHaveText('MARKET BENCHMARK')
  await goTo(page, 'audit-log')

  await expect(page.locator('.notice.success-notice')).toContainText('SHA-256 chain, HMAC signatures, and Merkle roots verified.')
  const metrics = page.locator('.metric-grid .metric-card')
  await expect(metrics.filter({ hasText: 'Total Events' })).toContainText('2')
  await expect(metrics.filter({ hasText: 'Local Only' })).toContainText('1')
  await expect(metrics.filter({ hasText: 'Minimized Remote' })).toContainText('1')
  await expect(page.locator('.table-card tbody tr')).toHaveCount(2)

  await page.getByRole('button', { name: 'LOCAL ONLY', exact: true }).click()
  await expect(page.locator('.table-card tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'TRANSFORM AND SEND', exact: true }).click()
  await expect(page.locator('.table-card tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(page.locator('.table-card tbody tr')).toHaveCount(2)

  const search = page.getByRole('searchbox', { name: 'Search audit entries' })
  await search.fill('benchmark')
  await expect(page.locator('.table-card tbody tr')).toHaveCount(1)
  await search.fill('no-such-operation-xyz')
  await expect(page.getByText('No matching entries')).toBeVisible()
})

test('simulator runs all seven probes and reports six prohibited attempts held', async ({ page }) => {
  await boot(page)
  await goTo(page, 'adversarial-simulator')

  await expect(page.locator('.attack-grid button')).toHaveCount(7)
  await page.getByRole('button', { name: 'Run All Attacks' }).click()

  const notice = page.locator('.notice').filter({ hasText: 'Adversarial Resistance' })
  await expect(notice).toContainText('PASS')
  await expect(notice).toContainText('6 prohibited attempts evaluated')

  const rows = page.locator('.table-card').filter({ hasText: 'Test Results' }).locator('tbody tr')
  await expect(rows).toHaveCount(7)
  await expect(rows.filter({ hasText: 'city_tier' })).toContainText('ALLOWED (schema safe)')
  await expect(rows.filter({ hasText: 'city_tier' })).toContainText('ALLOWED')
})

test('audit export downloads a verifiable Merkle proof bundle and clear wipes it', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'insights')
  await runAndExpect(page, 'Monthly Budget', /₹33,000/)
  await goTo(page, 'audit-log')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Export JSON/ }).click()
  const download = await downloadPromise
  const path = await download.path()
  expect(path).not.toBeNull()
  const exported = JSON.parse(readFileSync(path as string, 'utf8')) as {
    version: number
    size: number
    merkleRoot: string
    integrityVerified: boolean
    entries: Array<{ inclusionProof: unknown[] }>
  }
  expect(exported.version).toBe(2)
  expect(exported.size).toBe(1)
  expect(exported.integrityVerified).toBe(true)
  expect(exported.merkleRoot).toMatch(/^[0-9a-f]{64}$/)
  expect(exported.entries).toHaveLength(1)
  expect(Array.isArray(exported.entries[0].inclusionProof)).toBe(true)

  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(page.getByText('No operations recorded yet')).toBeVisible()
})

test('strict local-only hides the live probe and pending queue replay', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'settings')
  await openSwitch(page, 'Strict Local-Only Consent Mode')
  await goTo(page, 'adversarial-simulator')

  await expect(page.getByRole('button', { name: 'Disabled by consent' })).toBeDisabled()
  await goTo(page, 'insights')
  await expect(operationCard(page, 'Market Benchmark')).toContainText('Blocked')
})
