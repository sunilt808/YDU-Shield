import { defineConfig } from 'vitest/config'
import type { OutputBundle, Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "require-trusted-types-for 'script'",
  "trusted-types ydu-shield-service-worker ydu-shield-worker",
].join('; ')

function precacheManifest(): Plugin {
  return {
    name: 'ydu-shield-precache-manifest',
    generateBundle(_options, bundle: OutputBundle) {
      const assets = Object.values(bundle)
        .filter((entry) => entry.fileName.startsWith('assets/') && /\.(?:js|css)$/.test(entry.fileName))
        .map((entry) => `/${entry.fileName}`)
      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.json',
        source: JSON.stringify(assets),
      })
    },
  }
}

const apiProxy = {
  '/api': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: false,
  },
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    headers: {
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    },
    proxy: apiProxy,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./src/vitest.setup.ts'],
    clearMocks: true,
  },
})
