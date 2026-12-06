import { expect, test } from '@playwright/test'
import { boot, goTo, loadSample, operationCard, runAndExpect, SCREEN_TITLE, type ScreenName } from './helpers'

test('home shell renders the architecture and hero CTAs route into the workspace', async ({ page }) => {
  await boot(page)

  await expect(page.getByRole('heading', { level: 2, name: /YDU-Shield/ })).toBeVisible()
  await expect(page.getByText('5-Layer Privacy Architecture')).toBeVisible()
  await expect(page.locator('.pipeline-card')).toHaveCount(5)
  await expect(page.getByText('Local-Only Operations (5)')).toBeVisible()
  await expect(page.getByText('Minimized Remote Operations (3)')).toBeVisible()

  await page.getByRole('button', { name: /Open Workspace/ }).click()
  await expect(page.locator('.crumb strong')).toHaveText('Dashboard')

  await page.getByRole('link', { name: /^Home/ }).click()
  await expect(page.locator('.crumb strong')).toHaveText('Home')
  await page.getByRole('button', { name: /Enter Data Vault/ }).click()
  await expect(page.locator('.crumb strong')).toHaveText('Data Vault')

  await page.getByRole('link', { name: /^Home/ }).click()
  await page.getByRole('button', { name: /G7 Attack Simulator/ }).click()
  await expect(page.locator('.crumb strong')).toHaveText('Adversarial Simulator')
})

test('primary navigation reaches every screen', async ({ page }) => {
  await boot(page)
  const nav = page.getByRole('navigation', { name: 'Primary Navigation' })

  const order: ScreenName[] = [
    'dashboard',
    'data-vault',
    'insights',
    'inspector',
    'audit-log',
    'adversarial-simulator',
    'settings',
    'home',
  ]

  for (const screen of order) {
    await nav.getByRole('link', { name: new RegExp(`^${SCREEN_TITLE[screen]}`) }).click()
    await expect(page.locator('.crumb strong')).toHaveText(SCREEN_TITLE[screen])
    await expect(nav.getByRole('link', { name: new RegExp(`^${SCREEN_TITLE[screen]}`) })).toHaveAttribute('aria-current', 'page')
  }
})

test('dashboard shows an empty vault and its quick workflow links work', async ({ page }) => {
  await boot(page)
  await goTo(page, 'dashboard')

  const fields = page.locator('.metric-card').filter({ hasText: 'Local Vault Fields' })
  await expect(fields).toContainText('0 / 12')
  await expect(fields).toContainText('0% populated locally')
  await expect(page.getByText('No operations executed yet')).toBeVisible()
  await expect(page.locator('.workflow-card')).toHaveCount(3)

  await page.locator('.workflow-card').filter({ hasText: '2. Run Financial Insights' }).click()
  await expect(page.locator('.crumb strong')).toHaveText('Insights')
})

test('dashboard telemetry updates after one local and one remote operation', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  await goTo(page, 'insights')

  await runAndExpect(page, 'Monthly Budget', /₹33,000/)
  await expect(operationCard(page, 'Market Benchmark').getByRole('button', { name: 'Run' })).toBeEnabled()
  await runAndExpect(page, 'Market Benchmark', /top 50%|top 25%|bottom 50%|bottom 25%/i)

  await goTo(page, 'dashboard')
  await expect(page.locator('.metric-card').filter({ hasText: 'Local Vault Fields' })).toContainText('11 / 12')
  await expect(page.locator('.metric-card').filter({ hasText: 'Local-Only Runs' })).toContainText('1')
  await expect(page.locator('.metric-card').filter({ hasText: 'Minimized Remote' })).toContainText('1')
  await expect(page.locator('.metric-card').filter({ hasText: 'Outbound payload this session' })).toContainText(/[1-9]\d* B/)
  await expect(page.locator('.recent-row')).toHaveCount(2)
  await expect(page.locator('.recent-row').first()).toContainText('Market Benchmark')
})

test('mobile navigation opens, routes, and closes on selection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await boot(page)

  const rail = page.locator('.side-rail')
  await expect(rail).not.toHaveClass(/side-rail-open/)

  await page.getByRole('button', { name: 'Open navigation' }).click()
  await expect(rail).toHaveClass(/side-rail-open/)
  await rail.getByRole('link', { name: /^Dashboard/ }).click()
  await expect(page.locator('.crumb strong')).toHaveText('Dashboard')
  await expect(rail).not.toHaveClass(/side-rail-open/)

  await page.getByRole('button', { name: 'Open navigation' }).click()
  await expect(rail).toHaveClass(/side-rail-open/)
  await page.keyboard.press('Escape')
  await expect(rail).not.toHaveClass(/side-rail-open/)
})

test('network state chip reflects online and offline transitions', async ({ page, context }) => {
  await boot(page)
  const link = page.locator('.network-link')
  await expect(link).toContainText('Online — Cohort API active')

  await context.setOffline(true)
  await expect(link).toContainText('Offline — Local & Queue')

  await context.setOffline(false)
  await expect(link).toContainText('Online — Cohort API active')
})

test('topbar posture chip switches to Local-Only under strict consent', async ({ page }) => {
  await boot(page)
  await expect(page.locator('.service-state')).toContainText('Protected')

  await goTo(page, 'settings')
  await page.getByRole('switch', { name: 'Strict Local-Only Consent Mode' }).click()
  await expect(page.locator('.service-state')).toContainText('Local-Only')

  await goTo(page, 'dashboard')
  await expect(page.locator('.metric-card').filter({ hasText: 'Minimized Remote' })).toContainText('Strict Local-Only active')
})
