import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'

const backendDirectory = resolve(process.cwd(), '../backend')
const localPython = resolve(
  backendDirectory,
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
)
const python = process.env.PYTHON ?? (existsSync(localPython) ? `"${localPython}"` : process.platform === 'win32' ? 'python' : 'python3')

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    headless: true,
  },
  webServer: [
    {
      command: `${python} -m uvicorn app:app --host 127.0.0.1 --port 8000`,
      cwd: backendDirectory,
      url: 'http://127.0.0.1:8000/api/v1/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { ENV: 'development', DISABLE_RATE_LIMIT: '1' },
    },
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
      cwd: process.cwd(),
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
})
