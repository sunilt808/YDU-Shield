# Ledger Export Verification & Production Header Checklist

## 1. Verifying an Exported Audit Ledger (`version: 2`)

Clicking **Export JSON** in **Audit Log** downloads a JSON bundle containing:

- `version`: `2`
- `size`: total entry count
- `merkleRoot`: SHA-256 hex digest of the Merkle tree over all `leafHash` entries
- `integrityVerified`: boolean returned by `verifyChain()` in-browser at export time
- `entries`: ordered array of value-free ledger records, each carrying its `inclusionProof` (`{ sibling, side }[]`)

> **What can be verified offline vs. in-browser:** SHA-256 chain linkage (`previousHash` → `currentHash`) and Merkle inclusion proofs (`leafHash` → `merkleRoot`) can be checked completely offline by any third party. HMAC-SHA-256 signature verification uses the non-extractable key inside IndexedDB (`ydu-shield-crypto-keys`) and runs in-browser via `verifyChain()`.

### Hash & Merkle Rules ([ledger.ts](../frontend/src/core/ledger.ts))

For each entry in order (`i = 0 .. size - 1`):

1. `content` object preserves exact key order:
   `id`, `previousHash`, `operationId`, `decision`, `reason`, `timestamp`, `fieldsTransmitted`, `blockedFields`, `payloadHash`, `resultStatus`.
2. Expected `previousHash` is `"0".repeat(64)` for entry `0`, otherwise `entries[i - 1].currentHash`.
3. `currentHash === sha256(previousHash + JSON.stringify(content))`.
4. `leafHash === sha256(JSON.stringify({ ...content, currentHash }))`.
5. Starting from `value = entry.leafHash`, for each `{ sibling, side }` in `entry.inclusionProof`:
   - `value = sha256(side === "left" ? sibling + value : value + sibling)`
   - Final `value` must equal exported `merkleRoot`.

### Quick Offline Verification (Node 18+)

```bash
node -e '
const fs = require("fs"), crypto = require("crypto");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const bundle = JSON.parse(fs.readFileSync("ydu-shield-audit.json", "utf8"));
let prev = "0".repeat(64);
for (const e of bundle.entries) {
  if (e.previousHash !== prev) throw new Error("Chain break at " + e.id);
  const content = {
    id: e.id, previousHash: e.previousHash, operationId: e.operationId,
    decision: e.decision, reason: e.reason, timestamp: e.timestamp,
    fieldsTransmitted: e.fieldsTransmitted, blockedFields: e.blockedFields,
    payloadHash: e.payloadHash, resultStatus: e.resultStatus,
  };
  const ch = sha(prev + JSON.stringify(content));
  if (ch !== e.currentHash) throw new Error("Hash mismatch at " + e.id);
  let node = sha(JSON.stringify({ ...content, currentHash: ch }));
  if (node !== e.leafHash) throw new Error("Leaf mismatch at " + e.id);
  for (const step of e.inclusionProof) {
    node = sha(step.side === "left" ? step.sibling + node : node + step.sibling);
  }
  if (node !== bundle.merkleRoot) throw new Error("Merkle proof failed at " + e.id);
  prev = ch;
}
console.log("OK:", bundle.size, "entries verified against Merkle root", bundle.merkleRoot);
'
```

---

## 2. Production Deployment Header & Config Checklist

Before making any public deployment live:

1. **Host/CDN HTTP Security Headers** ([vercel.json](../vercel.json) & static-host fallback [frontend/public/_headers](../frontend/public/_headers)):
   - `Content-Security-Policy`: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; require-trusted-types-for 'script'; trusted-types ydu-shield-service-worker ydu-shield-worker`
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: DENY`
   - `Referrer-Policy: no-referrer`
   - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
   - On `/sw.js`: `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /`.
2. **Backend Environment (`render.yaml` / Render):**
   - `ENV=production` (disables `/docs` and `/redoc`)
   - `TRUSTED_PROXY_HOPS=1` (extracts client IP safely behind Render's proxy)
   - `ALLOWED_ORIGINS=https://<your-deployed-frontend>`
   - Ensure **`DISABLE_RATE_LIMIT` is unset** in production (`45 req/min` IP rate limiting active).
3. **Same-Origin Routing:**
   - Leave `VITE_API_URL` **unset** in production builds so requests go to same-origin `/api/v1/*` via Vercel's rewrite and pass through the Service Worker firewall.
4. **Keep-Warm Health Cron (20-Day Window):**
   - Point a `GET` cronjob (such as [cron-job.org](https://cron-job.org) every `10` minutes, `30s` timeout) at `https://ydu-shield-api.onrender.com/api/v1/health` with **no query parameters**.
   - `/api/v1/health` is exempt from IP rate limiting so periodic health pings never count toward `45 req/min` user quotas.
   - Paired with [keep-warm.yml](../.github/workflows/keep-warm.yml) (which auto-disables after `2026-12-26` UTC); note Render free instances share a `750h/month` account-wide free pool (`20 days × 24h = 480h`), so unused Render free services should remain paused.
