const CACHE = 'ydu-shield-shell-v2.0.0'
const PROHIBITED = new Set([
  'pan_number', 'aadhaar_number', 'account_number', 'ifsc_code',
  'exact_income', 'exact_expenses', 'exact_balance', 'loan_amount',
  'credit_limit', 'credit_outstanding', 'loan_emi', 'deductions', 'name', 'email', 'phone',
  'address', 'dob', 'password', 'token', 'ssn', 'upi_id', 'cvv', 'card_number',
])
const VECTOR_VALUES = {
  income_band: new Set(['0-5L', '5-10L', '10-20L', '20L+']),
  dti_bucket: new Set(['low', 'medium', 'high']),
  credit_tier: new Set(['unknown', 'prime', 'near-prime', 'subprime']),
  city_tier: new Set(['metro', 'tier1', 'tier2']),
  loan_purpose: new Set(['home', 'vehicle', 'education', 'personal', 'business']),
}
const POST_ENDPOINTS = {
  '/api/v1/insights/benchmark': 'benchmark_comparison',
  '/api/v1/insights/loan-eligibility': 'loan_eligibility',
  '/api/v1/insights/rate-percentile': 'rate_percentile',
}
const LDP_AGGREGATE_PATH = '/api/v1/ldp/aggregate'
const VECTOR_FIELDS = Object.keys(VECTOR_VALUES)
const ROOT_FIELDS = new Set(['operation_id', 'schema_version', 'request_id', 'derived_inputs'])

function normalizeKey(key) {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[-\s]/g, '_').toLowerCase()
}

function findForbidden(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 5) return []
  const found = []
  for (const [key, child] of Object.entries(value)) {
    if (PROHIBITED.has(normalizeKey(key))) found.push(key)
    found.push(...findForbidden(child, depth + 1))
  }
  return found
}

function deny(fields, message) {
  return new Response(JSON.stringify({ detail: message, blocked_fields: fields }), {
    status: 403,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function guardPost(request) {
  try {
    const body = JSON.parse(await request.clone().text())
    const forbidden = findForbidden(body)
    const objectBody = body && typeof body === 'object' && !Array.isArray(body)
    const pathname = new URL(request.url).pathname
    if (pathname === LDP_AGGREGATE_PATH) {
      const rootFields = objectBody ? Object.keys(body) : []
      const allowedRoot = ['schema_version', 'epsilon_total', 'reports']
      const extra = rootFields.filter((key) => !allowedRoot.includes(key))
      const reports = objectBody ? body.reports : null
      const epsilon = objectBody ? body.epsilon_total : null
      const invalid = !objectBody || body.schema_version !== '1.0' ||
        typeof epsilon !== 'number' || !Number.isFinite(epsilon) || epsilon < 0.1 || epsilon > 5 ||
        !Array.isArray(reports) || reports.length < 50 || reports.length > 500 ||
        rootFields.length !== allowedRoot.length
      const invalidReports = Array.isArray(reports) && reports.some((report) => {
        if (!report || typeof report !== 'object' || Array.isArray(report)) return true
        const keys = Object.keys(report)
        if (keys.length !== VECTOR_FIELDS.length || keys.some((key) => !Object.hasOwn(VECTOR_VALUES, key))) return true
        return VECTOR_FIELDS.some((key) => !VECTOR_VALUES[key].has(report[key]))
      })
      const blocked = [...new Set([...forbidden, ...extra, ...(invalid || invalidReports ? ['ldp_aggregate_payload'] : [])])]
      if (blocked.length) return deny(blocked, 'Blocked by YDU-Shield LDP egress firewall.')
      return fetch(request)
    }
    const vector = objectBody ? body.derived_inputs : null
    const objectVector = vector && typeof vector === 'object' && !Array.isArray(vector)
    const rootKeys = objectBody ? Object.keys(body) : []
    const vectorKeys = objectVector ? Object.keys(vector) : []
    const unexpectedRoot = objectBody ? rootKeys.filter((key) => !ROOT_FIELDS.has(key)) : ['payload']
    const unexpectedVector = objectVector
      ? vectorKeys.filter((key) => !Object.hasOwn(VECTOR_VALUES, key))
      : ['derived_inputs']
    const missingRoot = [...ROOT_FIELDS].filter((key) => !rootKeys.includes(key))
    const expectedVectorKeys = Object.keys(VECTOR_VALUES)
    const missingVector = expectedVectorKeys.filter((key) => !vectorKeys.includes(key))
    const invalidValues = objectVector
      ? expectedVectorKeys.filter((key) => !VECTOR_VALUES[key].has(vector[key]))
      : []
    const expectedOperation = POST_ENDPOINTS[pathname]
    const invalidOperation = !expectedOperation || body.operation_id !== expectedOperation
    const invalidMetadata = body.schema_version !== '1.0' ||
      typeof body.request_id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.request_id)
    const blocked = [...new Set([
      ...forbidden, ...unexpectedRoot, ...unexpectedVector,
      ...missingRoot, ...missingVector, ...invalidValues,
      ...(invalidOperation ? ['operation_id'] : []),
      ...(invalidMetadata ? ['request_metadata'] : []),
    ])]
    if (blocked.length) return deny(blocked, 'Blocked by YDU-Shield service-worker egress firewall.')
    return fetch(request)
  } catch {
    return deny([], 'Blocked by YDU-Shield service-worker firewall: invalid JSON payload.')
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then(async (cache) => {
    await cache.addAll(['/', '/index.html', '/manifest.webmanifest', '/shield-logo.svg'])
    const manifestResponse = await fetch('/precache-manifest.json', { cache: 'no-store' })
    if (!manifestResponse.ok) throw new Error('Unable to load the application precache manifest.')
    const assets = await manifestResponse.json()
    if (!Array.isArray(assets) || assets.some((asset) => typeof asset !== 'string' || !asset.startsWith('/assets/'))) {
      throw new Error('The application precache manifest is invalid.')
    }
    await cache.addAll(['/precache-manifest.json', ...assets])
  }).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.protocol === 'chrome-extension:' || url.pathname.startsWith('/@') || url.pathname.startsWith('/src/')) return
  if (url.origin === self.location.origin && request.method === 'POST' && url.pathname.startsWith('/api/')) {
    event.respondWith(guardPost(request))
    return
  }
  if (request.method !== 'GET') return
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request).catch(() => new Response(JSON.stringify({ detail: 'Offline — network unavailable.' }), { status: 503, headers: { 'Content-Type': 'application/json' } })))
    return
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) void caches.open(CACHE).then((cache) => cache.put('/index.html', response.clone()))
      return response
    }).catch(async () => await caches.match('/index.html') || new Response('Offline — YDU-Shield', { status: 503 })))
    return
  }
  if (url.origin === self.location.origin) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) void caches.open(CACHE).then((cache) => cache.put(request, response.clone()))
      return response
    })))
  }
})

self.addEventListener('sync', (event) => {
  if (event.tag === 'ydu-shield-queue-sync') {
    event.waitUntil(self.clients.matchAll({ type: 'window' }).then((clients) => {
      for (const client of clients) client.postMessage({ type: 'QUEUE_DRAIN', timestamp: Date.now() })
    }))
  }
})
