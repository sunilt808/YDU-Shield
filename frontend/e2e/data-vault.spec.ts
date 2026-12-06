import { expect, test } from '@playwright/test'
import {
  boot,
  envelopeMeta,
  goTo,
  loadSample,
  readRecord,
  waitForController,
} from './helpers'

test('loading the sample populates fields, completeness, and the minimization preview', async ({ page }) => {
  await boot(page)
  await loadSample(page)

  await expect(page.getByLabel('PAN Number')).toHaveValue('ABCDE1234F')
  await expect(page.getByLabel('Monthly Income')).toHaveValue('85000')
  await expect(page.getByLabel('Monthly Expenses')).toHaveValue('52000')
  await expect(page.getByLabel('Account Balance')).toHaveValue('18000')
  await expect(page.getByLabel('Credit Limit')).toHaveValue('60000')
  await expect(page.getByLabel('Credit Outstanding')).toHaveValue('12000')
  await expect(page.getByLabel('Existing EMI')).toHaveValue('12000')
  await expect(page.getByLabel('Eligible Tax Deductions')).toHaveValue('50000')
  await expect(page.getByLabel('City Tier')).toHaveValue('metro')
  await expect(page.getByLabel('Loan Purpose')).toHaveValue('personal')

  await expect(page.getByText('Profile completeness:')).toContainText('11')
  await expect(page.getByText('Profile completeness:')).toContainText('(92%)')
  await expect(page.getByRole('progressbar', { name: 'Profile completeness' })).toHaveAttribute('value', '92')

  const chips = page.locator('.vector-chip')
  await expect(chips).toHaveCount(5)
  for (const [field, value] of Object.entries({
    income_band: '10-20L',
    dti_bucket: 'low',
    credit_tier: 'prime',
    city_tier: 'metro',
    loan_purpose: 'personal',
  })) {
    await expect(chips.filter({ hasText: field })).toContainText(value)
  }
})

test('edits persist across reload and the ciphertext never stores raw values', async ({ page }) => {
  await boot(page)
  await loadSample(page)

  await expect.poll(() => envelopeMeta(page), { timeout: 10_000 }).not.toBeNull()
  const before = await envelopeMeta(page)
  expect(before).not.toBeNull()

  await page.getByLabel('Monthly Income').fill('1234567')
  await expect
    .poll(async () => (await envelopeMeta(page))?.length, { timeout: 10_000 })
    .not.toBe(before?.length)

  const envelope = await readRecord(page, 'ydu-shield-private-vault', 'encrypted-profile', 'current')
  expect(envelope).toBeTruthy()
  expect(JSON.stringify(envelope)).not.toContain('1234567')

  await page.reload()
  await waitForController(page)
  await expect(page.getByLabel('Monthly Income')).toHaveValue('1234567')
  await expect(page.getByText('Profile completeness:')).toContainText('11')
})

test('conservative classifier flags unknown keys prohibited and city tier public', async ({ page }) => {
  await boot(page)
  await goTo(page, 'data-vault')

  const keyInput = page.getByPlaceholder('Custom field key (e.g. upi_handle)')
  const valueInput = page.getByPlaceholder('Optional sample value (e.g. user@okaxis)')

  await keyInput.fill('upi_handle')
  await valueInput.fill('user@okaxis')
  await expect(page.locator('.classifier-result')).toContainText('PROHIBITED')
  await expect(page.locator('.classifier-result')).toContainText('allowedRemote=false')

  await keyInput.fill('city_tier')
  await expect(page.locator('.classifier-result')).toContainText('PUBLIC')
  await expect(page.locator('.classifier-result')).toContainText('allowedRemote=true')
})

test('passphrase lock rejects short secrets, then enables and removes the in-memory key', async ({ page }) => {
  await boot(page)
  await loadSample(page)
  const card = page.locator('.passphrase-card')
  await expect(card).toContainText('BROWSER KEY ONLY')

  await page.getByLabel('New vault passphrase').fill('short')
  await page.getByRole('button', { name: 'Enable Passphrase Lock' }).click()
  await expect(page.getByRole('alert')).toContainText('at least 8 characters')

  await page.getByLabel('New vault passphrase').fill('correct horse battery staple')
  await page.getByRole('button', { name: 'Enable Passphrase Lock' }).click()
  await expect(card).toContainText('PASSPHRASE ON', { timeout: 15_000 })

  await page.getByRole('button', { name: 'Remove Passphrase' }).click()
  await expect(card).toContainText('BROWSER KEY ONLY', { timeout: 15_000 })
})

test('Clear All empties the vault and resets completeness', async ({ page }) => {
  await boot(page)
  await loadSample(page)

  await page.getByRole('button', { name: 'Clear All' }).click()
  await expect(page.getByText('Profile completeness:')).toContainText('0 / 12')
  await expect(page.getByRole('progressbar', { name: 'Profile completeness' })).toHaveAttribute('value', '0')
  await expect(page.getByLabel('Monthly Income')).toHaveValue('')
  await expect(page.getByLabel('PAN Number')).toHaveValue('')
})
