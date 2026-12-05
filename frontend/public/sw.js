const CACHE = 'ydu-shield-shell-v1.0.0'
const PROHIBITED = new Set([
  'pan_number', 'aadhaar_number', 'account_number', 'ifsc_code',
  'exact_income', 'exact_expenses', 'exact_balance', 'loan_amount',
  'credit_limit', 'loan_emi', 'deductions', 'name', 'email', 'phone',
  'address', 'dob', 'password', 'token', 'ssn', 'upi_id', 'cvv', 'card_number',
])
const DERIVED = new Set(['income_band', 'dti_bucket', 'credit_tier', 'city_tier', 'loan_purpose'])

function findForbidden(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 5) return []
  const found = []
  for (const [key, child] of Object.entries(value)) {
    if (PROHIBITED.has(key.toLowerCase())) found.push(key)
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
    const vector = body && typeof body === 'object' ? body.derived_inputs : null
    const unknown = vector && typeof vector === 'object' && !Array.isArray(vector)
      ? Object.keys(vector).filter((key) => !DERIVED.has(key))
      : []
    const unexpectedRoot = body && typeof body === 'object' && !Array.isArray(body)
      ? Object.keys(body).filter((key) => !['operation_id', 'schema_version', 'request_id', 'derived_inputs'].includes(key))
      : ['payload']
    const blocked = [...new Set([...forbidden, ...unknown, ...unexpectedRoot])]
    if (blocked.length) return deny(blocked, 'Blocked by YDU-Shield service-worker egress firewall.')
    return fetch(request)
  } catch {
    return deny([], 'Blocked by YDU-Shield service-worker firewall: invalid JSON payload.')
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(['/', '/index.html', '/manifest.webmanifest', '/shield-logo.svg'])).then(() => self.skipWaiting()))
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
