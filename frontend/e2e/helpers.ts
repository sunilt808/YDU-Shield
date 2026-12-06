import { expect, type Locator, type Page } from '@playwright/test'

export const SCREEN_TITLE = {
  home: 'Home',
  dashboard: 'Dashboard',
  'data-vault': 'Data Vault',
  insights: 'Insights',
  inspector: 'Inspector',
  'audit-log': 'Audit Log',
  'adversarial-simulator': 'Adversarial Simulator',
  settings: 'Settings',
} as const

export type ScreenName = keyof typeof SCREEN_TITLE

export const SAMPLE = {
  pan: 'ABCDE1234F',
  account: '1234567890',
  income: '85000',
  expenses: '52000',
  balance: '18000',
  creditLimit: '60000',
  creditOutstanding: '12000',
  emi: '12000',
  deductions: '50000',
} as const

export const SAMPLE_VECTOR = {
  income_band: '10-20L',
  dti_bucket: 'low',
  credit_tier: 'prime',
  city_tier: 'metro',
  loan_purpose: 'personal',
} as const

export const COHORT_FIELDS = [
  'city_tier',
  'credit_tier',
  'dti_bucket',
  'income_band',
  'loan_purpose',
] as const

export async function waitForController(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, {
    timeout: 20_000,
  })
}

/** Loads the production preview and waits until the service-worker firewall controls the page. */
export async function boot(page: Page): Promise<void> {
  await page.goto('/#/home')
  await waitForController(page)
}

/** In-app navigation via the hash router; avoids reloading the document and dropping SW control. */
export async function goTo(page: Page, screen: ScreenName): Promise<void> {
  await page.evaluate((next) => {
    window.location.hash = next
  }, screen)
  await expect(page.locator('.crumb strong')).toHaveText(SCREEN_TITLE[screen])
}

export async function loadSample(page: Page): Promise<void> {
  await goTo(page, 'data-vault')
  await page.getByRole('button', { name: /Load Sample/ }).click()
  await expect(page.getByLabel(/Monthly Income/)).toHaveValue(SAMPLE.income)
  await expect.poll(() => envelopeMeta(page), { timeout: 10_000 }).not.toBeNull()
}

export function operationCard(page: Page, label: string): Locator {
  return page.locator('.operation-card').filter({ hasText: label })
}

/**
 * Runs an operation from the Insights grid. Waits for the policy card's action to be enabled
 * (so the operation is actually allowed to run) and then for its result banner to appear.
 */
export async function runOperation(page: Page, label: string): Promise<Locator> {
  const card = operationCard(page, label)
  const action = card.getByRole('button', { name: /^(Run|Queue)$/ })
  await expect(action).toBeEnabled()
  await action.click()
  await expect(page.locator('.result-banner .result-banner-top small')).toHaveText(label.toUpperCase())
  return page.locator('.result-banner')
}

export async function runAndExpect(page: Page, label: string, expected: RegExp): Promise<Locator> {
  const banner = await runOperation(page, label)
  await expect(banner.locator('.result-banner-top strong')).toContainText(expected)
  return banner
}

export type CapturedPost = { url: string; payload: Record<string, unknown> | null }

/** Collects only page-originated cohort POSTs (the service-worker's forwarded copy is ignored). */
export function collectCohortPosts(page: Page): CapturedPost[] {
  const posts: CapturedPost[] = []
  page.context().on('request', (request) => {
    if (request.serviceWorker()) return
    if (request.method() !== 'POST') return
    if (!request.url().includes('/api/v1/insights/')) return
    let payload: Record<string, unknown> | null = null
    try {
      payload = request.postDataJSON() as Record<string, unknown>
    } catch {
      payload = null
    }
    posts.push({ url: request.url(), payload })
  })
  return posts
}

export async function openSwitch(page: Page, name: string): Promise<void> {
  const control = page.getByRole('switch', { name })
  await expect(control).toBeVisible()
  if ((await control.getAttribute('aria-checked')) !== 'true') await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
}

export async function closeSwitch(page: Page, name: string): Promise<void> {
  const control = page.getByRole('switch', { name })
  if ((await control.getAttribute('aria-checked')) === 'true') await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'false')
}

type EnvelopeMeta = { version: number; length: number } | null

/** Reads only structural metadata of the encrypted vault record (never decrypts it). */
export async function envelopeMeta(page: Page): Promise<EnvelopeMeta> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ydu-shield-private-vault', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    if (!db.objectStoreNames.contains('encrypted-profile')) return null
    return new Promise<EnvelopeMeta>((resolve, reject) => {
      const request = db
        .transaction('encrypted-profile')
        .objectStore('encrypted-profile')
        .get('current')
      request.onsuccess = () => {
        const value = request.result as { version?: number; ciphertext?: ArrayBuffer } | undefined
        resolve(value ? { version: value.version ?? 0, length: value.ciphertext?.byteLength ?? 0 } : null)
      }
      request.onerror = () => reject(request.error)
    })
  })
}

export async function readRecord(page: Page, database: string, store: string, key: string): Promise<unknown> {
  return page.evaluate(
    async ([dbName, storeName, recordKey]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      if (!db.objectStoreNames.contains(storeName)) return undefined
      return new Promise((resolve, reject) => {
        const request = db.transaction(storeName).objectStore(storeName).get(recordKey)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    },
    [database, store, key],
  )
}

export async function readAll(page: Page, database: string, store: string): Promise<unknown[]> {
  return page.evaluate(
    async ([dbName, storeName]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      if (!db.objectStoreNames.contains(storeName)) return []
      return new Promise((resolve, reject) => {
        const request = db.transaction(storeName).objectStore(storeName).getAll()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    },
    [database, store],
  )
}

export async function seedRecord(
  page: Page,
  database: string,
  store: string,
  key: string,
  value: unknown,
): Promise<void> {
  const args: [string, string, string, unknown] = [database, store, key, value]
  await page.evaluate(
    async ([dbName, storeName, recordKey, recordValue]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1)
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(storeName)) {
            request.result.createObjectStore(storeName)
          }
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite')
        tx.objectStore(storeName).put(recordValue, recordKey)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      })
    },
    args,
  )
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
